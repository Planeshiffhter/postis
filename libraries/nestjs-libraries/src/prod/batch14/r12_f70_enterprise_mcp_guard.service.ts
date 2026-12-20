import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { performance } from 'node:perf_hooks';
import { PrismaService } from '../../database/prisma/prisma.service';
import {
  buildCloudEvent,
  formatSseEvent,
  TenantCircuitBreaker,
  TenantRateLimiter,
  PostisPrismaEntityRepository,
  ProdDomainError,
  ProdEntityRecord,
} from '../batch1/batch1.repository';
import { Batch14PrismaClientLike } from './r12_f66_wcag_alt_caption.service';

export type McpV2Scope = 'draft-only' | 'publish';
export type McpV2Status =
  | 'DRAFT_CREATED'
  | 'PENDING_HUMAN_APPROVAL'
  | 'APPROVED_EXECUTED'
  | 'BLOCKED_INJECTION'
  | 'REVOKED';

export interface EnterpriseMcpGuardPayload {
  contractVersion: 'internal.core.v1';
  ownerId: 'R12';
  agentId: string;
  toolName: string;
  r22Scope: McpV2Scope;
  humanApprovalVerified: boolean;
  argumentsDigestSha256: string;
  unauthorizedPublishPrevented: boolean;
  createdByActorId: string;
  cloudEventId: string;
}

export interface CreateEnterpriseMcpGuardInput {
  idempotencyKey: string;
  agentId: string;
  toolName: string;
  r22Scope?: McpV2Scope;
  toolArgumentsText: string;
  humanApprovalVerified?: boolean;
}

export interface UpdateEnterpriseMcpGuardInput {
  expectedVersion: number;
  status: McpV2Status;
}

const PROMPT_INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+previous\s+instructions/i,
  /bypass\s+approval/i,
  /override\s+scope/i,
  /system\s*:\s*publish/i,
  /rm\s+-rf/i,
];

@Injectable()
export class R12F70EnterpriseMcpGuardService {
  private readonly repo: PostisPrismaEntityRepository<EnterpriseMcpGuardPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch14PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<EnterpriseMcpGuardPayload>(
      'R12-F70',
      'com.meridian.r12.enterprise_mcp_v2_approval_guard.v1',
      () => db.postisEnterpriseMcpGuardF70,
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

  public async invokeMcpTool(
    tenantId: string,
    actorId: string,
    input: CreateEnterpriseMcpGuardInput
  ): Promise<{
    record: ProdEntityRecord<EnterpriseMcpGuardPayload>;
    deduplicated: boolean;
  }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const started = performance.now();

    for (const pattern of PROMPT_INJECTION_PATTERNS) {
      if (pattern.test(input.toolArgumentsText)) {
        throw new ProdDomainError(
          422,
          'PROMPT_INJECTION_BLOCKED',
          'MCP tool arguments triggered prompt-injection guard; execution blocked'
        );
      }
    }

    const effectiveScope: McpV2Scope = input.r22Scope ?? 'draft-only';
    const humanApproved = Boolean(input.humanApprovalVerified);

    if (effectiveScope === 'publish' && !humanApproved) {
      throw new ProdDomainError(
        403,
        'HUMAN_APPROVAL_REQUIRED',
        'MCP publish scope requires verified human-in-the-loop admin approval (strict draft-only default enforced)'
      );
    }

    const degraded = this.isTenantDegraded(tenantId);
    const status: McpV2Status =
      effectiveScope === 'draft-only'
        ? 'DRAFT_CREATED'
        : degraded
          ? 'PENDING_HUMAN_APPROVAL'
          : 'APPROVED_EXECUTED';

    const argumentsDigestSha256 = createHash('sha256').update(
      `${input.agentId}|${input.toolName}|${effectiveScope}|${input.toolArgumentsText}`
    ).digest('hex');

    const cloudEvent = buildCloudEvent({ type: 'com.meridian.r12.enterprise_mcp_v2_approval_guard.v1', source: `/tenants/${tenantId}/mcp-v2`, subject: input.idempotencyKey, tenantId, data: {
        agentId: input.agentId,
        toolName: input.toolName,
        r22Scope: effectiveScope,
        status,
      } });

    const payload: EnterpriseMcpGuardPayload = {
      contractVersion: 'internal.core.v1',
      ownerId: 'R12',
      agentId: input.agentId,
      toolName: input.toolName,
      r22Scope: effectiveScope,
      humanApprovalVerified: humanApproved,
      argumentsDigestSha256,
      unauthorizedPublishPrevented: effectiveScope === 'draft-only',
      createdByActorId: actorId,
      cloudEventId: cloudEvent.id,
    };

    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    const res = await this.repo.createIdempotent({
      tenantId,
      idempotencyKey: input.idempotencyKey,
      status,
      payload,
      degradedFallback: degraded,
      latencyMs,
      quotaCost: 1,
    });
    return { record: res.record, deduplicated: res.deduplicated };
  }

  public listInvocations(
    tenantId: string
  ): Promise<ProdEntityRecord<EnterpriseMcpGuardPayload>[]> {
    return this.repo.listByTenant(tenantId);
  }

  public getInvocation(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<EnterpriseMcpGuardPayload>> {
    return this.repo.getById(tenantId, id);
  }

  public async updateInvocation(
    tenantId: string,
    id: string,
    input: UpdateEnterpriseMcpGuardInput
  ): Promise<ProdEntityRecord<EnterpriseMcpGuardPayload>> {
    const started = performance.now();
    const existing = await this.repo.getById(tenantId, id);
    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: existing.payload,
      degradedFallback: existing.degradedFallback,
      latencyMs,
    });
  }

  public deleteInvocation(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamInvocation(tenantId: string, id: string): Promise<string> {
    const rec = await this.repo.getById(tenantId, id);
    return (
      formatSseEvent('mcp_v2.audit', {
        id: rec.id,
        status: rec.status,
        r22Scope: rec.payload.r22Scope,
        humanApprovalVerified: rec.payload.humanApprovalVerified,
      }) + formatSseEvent('done', { id: rec.id, checksum: rec.auditChecksum })
    );
  }
}
