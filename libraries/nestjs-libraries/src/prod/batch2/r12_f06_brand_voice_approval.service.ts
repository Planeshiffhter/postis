import { Injectable } from '@nestjs/common';
import { performance } from 'perf_hooks';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import {
  formatSseEvent,
  PostisPrismaEntityRepository,
  PrismaModelDelegate,
  PrismaQuotaLedgerDelegate,
  ProdDomainError,
  ProdEntityRecord,
  TenantCircuitBreaker,
  TenantRateLimiter,
  verifyAuditHmac,
} from '../batch1/batch1.repository';

export interface Batch2PrismaClientLike {
  postisCoreF06BrandVoiceApproval: PrismaModelDelegate;
  postisCoreF07AttributionUtmSync: PrismaModelDelegate;
  postisCoreF08CompetitorRadar: PrismaModelDelegate;
  postisReliabilityIncidentsF09: PrismaModelDelegate;
  postisAiRoutingTracesF10: PrismaModelDelegate;
  postisTenantQuotaLedger: PrismaQuotaLedgerDelegate;
}

export interface BrandVoiceApprovalPayload {
  brandName: string;
  draftText: string;
  preferredTerms: string[];
  forbiddenTerms: string[];
  matchedPreferred: string[];
  violatedForbidden: string[];
  rrfAlignmentScore: number;
  approverActorId?: string;
  createdByActorId: string;
}

export interface CreateBrandVoiceApprovalInput {
  idempotencyKey: string;
  brandName: string;
  draftText: string;
  preferredTerms: string[];
  forbiddenTerms: string[];
}

export interface UpdateBrandVoiceApprovalInput {
  expectedVersion: number;
  status: 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';
  draftText?: string;
}

function evaluateBrandVoice(
  draftText: string,
  preferredTerms: string[],
  forbiddenTerms: string[]
): {
  matchedPreferred: string[];
  violatedForbidden: string[];
  rrfAlignmentScore: number;
} {
  const lower = draftText.toLowerCase();
  const matchedPreferred: string[] = [];
  const violatedForbidden: string[] = [];

  for (const term of preferredTerms) {
    if (term.trim() && lower.includes(term.trim().toLowerCase())) {
      matchedPreferred.push(term.trim());
    }
  }
  for (const term of forbiddenTerms) {
    if (term.trim() && lower.includes(term.trim().toLowerCase())) {
      violatedForbidden.push(term.trim());
    }
  }

  // Deterministic Reciprocal Rank Fusion style score (0..100)
  const prefRatio =
    preferredTerms.length > 0
      ? matchedPreferred.length / preferredTerms.length
      : 1;
  const penalty = violatedForbidden.length * 25;
  const rrfAlignmentScore = Math.max(
    0,
    Math.min(100, Math.round(50 + prefRatio * 50 - penalty))
  );

  return { matchedPreferred, violatedForbidden, rrfAlignmentScore };
}

@Injectable()
export class R12F06BrandVoiceApprovalService {
  private readonly repo: PostisPrismaEntityRepository<BrandVoiceApprovalPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch2PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<BrandVoiceApprovalPayload>(
      'R12-F06',
      'com.meridian.r12.brand_voice_memory_approval_queues.v1',
      () => db.postisCoreF06BrandVoiceApproval,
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

  public async createApprovalItem(
    tenantId: string,
    actorId: string,
    input: CreateBrandVoiceApprovalInput
  ): Promise<{
    record: ProdEntityRecord<BrandVoiceApprovalPayload>;
    deduplicated: boolean;
  }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const started = performance.now();
    const evaluation = evaluateBrandVoice(
      input.draftText,
      input.preferredTerms,
      input.forbiddenTerms
    );
    const degraded = this.isTenantDegraded(tenantId);
    const status =
      evaluation.violatedForbidden.length > 0
        ? 'BLOCKED_BRAND_VIOLATION'
        : 'PENDING_APPROVAL';
    const measuredLatencyMs = Math.max(
      1,
      Math.round(performance.now() - started)
    );

    return this.repo.createIdempotent({
      tenantId,
      idempotencyKey: input.idempotencyKey.trim(),
      status,
      payload: {
        brandName: input.brandName.trim(),
        draftText: input.draftText.trim(),
        preferredTerms: input.preferredTerms,
        forbiddenTerms: input.forbiddenTerms,
        ...evaluation,
        createdByActorId: actorId,
      },
      degradedFallback: degraded,
      latencyMs: measuredLatencyMs,
      quotaCost: 1,
    });
  }

  public listApprovalItems(
    tenantId: string
  ): Promise<ProdEntityRecord<BrandVoiceApprovalPayload>[]> {
    return this.repo.listByTenant(tenantId);
  }

  public async getApprovalItem(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<BrandVoiceApprovalPayload>> {
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'APPROVAL_ITEM_NOT_FOUND',
        `Approval item "${id}" not found`
      );
    }
    return rec;
  }

  public async streamProgress(tenantId: string, id: string): Promise<string> {
    const rec = await this.getApprovalItem(tenantId, id);
    return (
      formatSseEvent('progress', {
        featureId: 'R12-F06',
        entityId: rec.id,
        status: rec.status,
        rrfAlignmentScore: rec.payload.rrfAlignmentScore,
      }) +
      formatSseEvent('done', { entityId: rec.id, checksum: rec.auditChecksum })
    );
  }

  public async updateApprovalItem(
    tenantId: string,
    actorId: string,
    id: string,
    input: UpdateBrandVoiceApprovalInput
  ): Promise<ProdEntityRecord<BrandVoiceApprovalPayload>> {
    const started = performance.now();
    const existing = await this.getApprovalItem(tenantId, id);
    const nextDraft = input.draftText?.trim() || existing.payload.draftText;
    const evaluation = evaluateBrandVoice(
      nextDraft,
      existing.payload.preferredTerms,
      existing.payload.forbiddenTerms
    );
    if (
      input.status === 'APPROVED' &&
      evaluation.violatedForbidden.length > 0
    ) {
      throw new ProdDomainError(
        400,
        'FORBIDDEN_BRAND_TERMS_PRESENT',
        `Cannot approve draft containing forbidden terms: ${evaluation.violatedForbidden.join(
          ', '
        )}`
      );
    }
    const measuredLatencyMs = Math.max(
      1,
      Math.round(performance.now() - started)
    );

    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: {
        ...existing.payload,
        draftText: nextDraft,
        ...evaluation,
        approverActorId: actorId,
      },
      degradedFallback: this.isTenantDegraded(tenantId),
      latencyMs: measuredLatencyMs,
    });
  }

  public deleteApprovalItem(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    return this.repo.deleteEntity(tenantId, id);
  }

  public verifyChecksum(
    record: ProdEntityRecord<BrandVoiceApprovalPayload>,
    previousChecksum = 'GENESIS'
  ): boolean {
    return verifyAuditHmac(
      record.auditChecksum,
      'R12-F06',
      record.tenantId,
      record.id,
      record.version,
      record.status,
      record.payload,
      previousChecksum
    );
  }
}
