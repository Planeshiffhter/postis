import { createHash } from 'node:crypto';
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
  verifyAuditHmac,
} from '../batch1/batch1.repository';
import { Batch11PrismaClientLike } from './r12_f51_evergreen_recycle.service';

export interface ClaimTruthGuardPayload {
  contractVersion: 'internal.claim_truth_guard.v1';
  ownerId: 'R12';
  crossRepoRefs: ['R24', 'R38'];
  corpusId: string;
  draftDigestSha256: string;
  unverifiedClaimsCount: number;
  r24RagLatencyMs: number;
  usedR24Cache: boolean;
  manualEditRatePct: number;
  createdByActorId: string;
}

export interface CreateClaimTruthInput {
  idempotencyKey: string;
  corpusId: string;
  draftText: string;
  unverifiedClaimsCount: number;
  r24RagLatencyMs: number;
  manualEditRatePct?: number;
}

export interface UpdateClaimTruthInput {
  expectedVersion: number;
  status: 'VERIFIED' | 'PUBLISHED' | 'FLAGGED';
  manualEditRatePct?: number;
}

@Injectable()
export class R12F52ClaimTruthGuardService {
  private readonly repo: PostisPrismaEntityRepository<ClaimTruthGuardPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch11PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<ClaimTruthGuardPayload>(
      'R12-F52',
      'com.meridian.r12.ai_brand_voice_claim_truth_guard.v1',
      () => db.postisClaimTruthGuardsF52,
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

  public async verifyDraft(
    tenantId: string,
    actorId: string,
    input: CreateClaimTruthInput
  ): Promise<ProdEntityRecord<ClaimTruthGuardPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    if (this.circuitBreaker.isOpen(tenantId)) {
      throw new ProdDomainError(
        503,
        'CIRCUIT_BREAKER_OPEN',
        'Circuit breaker is open for tenant'
      );
    }
    if (this.degradedTenants.has(tenantId)) {
      throw new ProdDomainError(
        503,
        'CLAIM_TRUTH_GUARD_DEGRADED_FAIL_CLOSED',
        'R24/R38 claim-truth guard fails closed while degraded'
      );
    }

    if (input.unverifiedClaimsCount > 0) {
      throw new ProdDomainError(
        400,
        'UNVERIFIED_CLAIM_BLOCKED',
        `Draft blocked: ${input.unverifiedClaimsCount} unverified claim(s) not grounded in R24 corpus`
      );
    }

    const usedR24Cache = input.r24RagLatencyMs < 40;
    const draftDigestSha256 = createHash('sha256')
      .update(`${tenantId}|${input.corpusId}|${input.draftText}`)
      .digest('hex');

    const latencyMs = Math.max(1, Math.round(performance.now() - start));
    const payload: ClaimTruthGuardPayload = {
      contractVersion: 'internal.claim_truth_guard.v1',
      ownerId: 'R12',
      crossRepoRefs: ['R24', 'R38'],
      corpusId: input.corpusId,
      draftDigestSha256,
      unverifiedClaimsCount: 0,
      r24RagLatencyMs: input.r24RagLatencyMs,
      usedR24Cache,
      manualEditRatePct: input.manualEditRatePct ?? 1.2,
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: 'VERIFIED',
        payload,
        degradedFallback: !usedR24Cache,
        latencyMs,
      });
      return res.record;
    } catch (err) {
      this.circuitBreaker.recordFailure(tenantId);
      throw err;
    }
  }

  public async listChecks(
    tenantId: string
  ): Promise<ProdEntityRecord<ClaimTruthGuardPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getCheck(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<ClaimTruthGuardPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'CLAIM_CHECK_NOT_FOUND',
        `Claim-truth guard check "${id}" not found`
      );
    }
    if (
      rec.version === 1 &&
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F52',
        rec.tenantId,
        rec.id,
        rec.version,
        rec.status,
        rec.payload,
        'GENESIS'
      )
    ) {
      throw new ProdDomainError(
        409,
        'AUDIT_HMAC_MISMATCH',
        'Audit HMAC verification failed'
      );
    }
    return rec;
  }

  public async updateCheck(
    tenantId: string,
    id: string,
    input: UpdateClaimTruthInput
  ): Promise<ProdEntityRecord<ClaimTruthGuardPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.getCheck(tenantId, id);
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: {
        ...existing.payload,
        manualEditRatePct:
          input.manualEditRatePct ?? existing.payload.manualEditRatePct,
      },
      degradedFallback: !existing.payload.usedR24Cache,
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
    });
  }

  public async deleteCheck(
    tenantId: string,
    id: string
  ): Promise<{ deleted: true; id: string }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    await this.repo.deleteEntity(tenantId, id);
    return { deleted: true, id };
  }

  public async streamCheck(tenantId: string, id: string): Promise<string> {
    const rec = await this.getCheck(tenantId, id);
    return formatSseEvent('claim.truth.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      status: rec.status,
      usedR24Cache: rec.payload.usedR24Cache,
      manualEditRatePct: rec.payload.manualEditRatePct,
      version: rec.version,
    });
  }
}
