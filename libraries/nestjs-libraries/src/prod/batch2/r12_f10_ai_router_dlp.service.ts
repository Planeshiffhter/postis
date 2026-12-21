import { Injectable } from '@nestjs/common';
import { performance } from 'perf_hooks';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import {
  formatSseEvent,
  PostisPrismaEntityRepository,
  ProdDomainError,
  ProdEntityRecord,
  TenantCircuitBreaker,
  TenantRateLimiter,
} from '../batch1/batch1.repository';
import { Batch2PrismaClientLike } from './r12_f06_brand_voice_approval.service';

export type AiRoutingPreference = 'cost' | 'latency' | 'quality' | 'balanced';

export interface AiRoutingTracePayload {
  sanitizedPrompt: string;
  dlpRedactions: string[];
  selectedModel: string;
  preference: AiRoutingPreference;
  estimatedTokens: number;
  routingMode: 'R38_PARETO_LIVE' | 'LOCAL_BYOK_FALLBACK';
  createdByActorId: string;
}

export interface CreateAiRouteInput {
  idempotencyKey: string;
  prompt: string;
  preference?: AiRoutingPreference;
  maxTokens?: number;
}

export interface UpdateAiRouteInput {
  expectedVersion: number;
  status: 'ROUTED' | 'COMPLETED' | 'BLOCKED_DLP';
}

const DLP_RULES: Array<{ label: string; pattern: RegExp }> = [
  { label: 'EMAIL', pattern: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi },
  { label: 'SSN', pattern: /\b\d{3}-\d{2}-\d{4}\b/g },
  {
    label: 'API_KEY',
    pattern: /\b(?:sk|pk)_(?:live|test)_[A-Za-z0-9]{10,}\b/g,
  },
  { label: 'AWS_KEY', pattern: /\bAKIA[0-9A-Z]{16}\b/g },
  {
    label: 'CREDIT_CARD',
    pattern: /\b(?:\d[ -]*?){13,16}\b/g,
  },
];

function applyDlpGuardrails(prompt: string): {
  sanitizedPrompt: string;
  dlpRedactions: string[];
} {
  let sanitized = prompt;
  const redactions: string[] = [];
  for (const rule of DLP_RULES) {
    rule.pattern.lastIndex = 0;
    if (rule.pattern.test(sanitized)) {
      redactions.push(rule.label);
      rule.pattern.lastIndex = 0;
      sanitized = sanitized.replace(rule.pattern, `[REDACTED_${rule.label}]`);
      rule.pattern.lastIndex = 0;
    }
  }
  return { sanitizedPrompt: sanitized, dlpRedactions: redactions };
}

function selectParetoModel(
  preference: AiRoutingPreference,
  degraded: boolean
): string {
  if (degraded) {
    return 'local/byok-deterministic-fallback';
  }
  switch (preference) {
    case 'cost':
      return 'r38/gemini-2.5-flash-lite';
    case 'latency':
      return 'r38/gemini-2.5-flash';
    case 'quality':
      return 'r38/gemini-2.5-pro';
    default:
      return 'r38/gemini-2.5-flash-balanced';
  }
}

@Injectable()
export class R12F10AiRouterDlpService {
  private readonly repo: PostisPrismaEntityRepository<AiRoutingTracePayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch2PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<AiRoutingTracePayload>(
      'R12-F10',
      'com.meridian.r12.r38_unified_ai_router_dlp_guardrails.v1',
      () => db.postisAiRoutingTracesF10,
      () => db.postisTenantQuotaLedger
    );
  }

  public setTenantDegraded(tenantId: string, degraded: boolean): void {
    if (degraded) {
      this.degradedTenants.add(tenantId);
    } else {
      this.degradedTenants.delete(tenantId);
    }
  }

  public isTenantDegraded(tenantId: string): boolean {
    return (
      this.degradedTenants.has(tenantId) || this.circuitBreaker.isOpen(tenantId)
    );
  }

  public async routePrompt(
    tenantId: string,
    actorId: string,
    input: CreateAiRouteInput
  ): Promise<{
    record: ProdEntityRecord<AiRoutingTracePayload>;
    deduplicated: boolean;
  }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const started = performance.now();

    const { sanitizedPrompt, dlpRedactions } = applyDlpGuardrails(input.prompt);
    const preference: AiRoutingPreference = input.preference ?? 'balanced';
    const degraded = this.isTenantDegraded(tenantId);
    const selectedModel = selectParetoModel(preference, degraded);
    const estimatedTokens = Math.min(
      input.maxTokens ?? 4096,
      Math.max(16, Math.ceil(sanitizedPrompt.length / 4))
    );
    const measuredLatencyMs = Math.max(
      1,
      Math.round(performance.now() - started)
    );

    return this.repo.createIdempotent({
      tenantId,
      idempotencyKey: input.idempotencyKey.trim(),
      status: 'ROUTED',
      payload: {
        sanitizedPrompt,
        dlpRedactions,
        selectedModel,
        preference,
        estimatedTokens,
        routingMode: degraded ? 'LOCAL_BYOK_FALLBACK' : 'R38_PARETO_LIVE',
        createdByActorId: actorId,
      },
      degradedFallback: degraded,
      latencyMs: measuredLatencyMs,
      quotaCost: estimatedTokens,
      quotaLimit: 500_000,
    });
  }

  public listTraces(
    tenantId: string
  ): Promise<ProdEntityRecord<AiRoutingTracePayload>[]> {
    return this.repo.listByTenant(tenantId);
  }

  public async getTrace(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<AiRoutingTracePayload>> {
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'AI_TRACE_NOT_FOUND',
        `AI routing trace "${id}" not found`
      );
    }
    return rec;
  }

  public async streamProgress(tenantId: string, id: string): Promise<string> {
    const rec = await this.getTrace(tenantId, id);
    return (
      formatSseEvent('progress', {
        featureId: 'R12-F10',
        entityId: rec.id,
        selectedModel: rec.payload.selectedModel,
        dlpRedactions: rec.payload.dlpRedactions,
      }) +
      formatSseEvent('done', { entityId: rec.id, checksum: rec.auditChecksum })
    );
  }

  public async updateTrace(
    tenantId: string,
    id: string,
    input: UpdateAiRouteInput
  ): Promise<ProdEntityRecord<AiRoutingTracePayload>> {
    const started = performance.now();
    const existing = await this.getTrace(tenantId, id);
    const measuredLatencyMs = Math.max(
      1,
      Math.round(performance.now() - started)
    );
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: existing.payload,
      degradedFallback: this.isTenantDegraded(tenantId),
      latencyMs: measuredLatencyMs,
    });
  }

  /**
   * Soft-deletes the trace ONLY; consumed token budget in postis_tenant_quota_ledger
   * is immutable and NEVER refunded.
   */
  public deleteTrace(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    return this.repo.deleteEntity(tenantId, id);
  }

  public getQuotaConsumed(tenantId: string): Promise<number> {
    return this.repo.getQuotaConsumed(tenantId);
  }
}
