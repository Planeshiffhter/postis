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
import { Batch12PrismaClientLike } from './r12_f56_worm_archive.service';

export interface CommunityRuleLintPayload {
  contractVersion: 'internal.community_rule_linter.v1';
  ownerId: 'R12';
  crossRepoRefs: ['R24', 'R38'];
  platform: 'reddit' | 'bluesky';
  communityId: string;
  violatesRule: false;
  ruleCacheAgeHours: number;
  staleRefreshRequired: boolean;
  createdByActorId: string;
}

export interface CreateCommunityLintInput {
  idempotencyKey: string;
  platform: 'reddit' | 'bluesky';
  communityId: string;
  violatesRule: boolean;
  violationReason?: string;
  ruleCacheAgeHours: number;
}

export interface UpdateCommunityLintInput {
  expectedVersion: number;
  status: 'CLEARED' | 'REFRESH_QUEUED';
  ruleCacheAgeHours?: number;
}

@Injectable()
export class R12F59CommunityRuleLinterService {
  private readonly repo: PostisPrismaEntityRepository<CommunityRuleLintPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch12PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<CommunityRuleLintPayload>(
      'R12-F59',
      'com.meridian.r12.reddit_bluesky_community_rule_linter.v1',
      () => db.postisCommunityRuleLintsF59,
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

  public async lintPost(
    tenantId: string,
    actorId: string,
    input: CreateCommunityLintInput
  ): Promise<ProdEntityRecord<CommunityRuleLintPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    if (this.circuitBreaker.isOpen(tenantId)) {
      throw new ProdDomainError(
        503,
        'CIRCUIT_BREAKER_OPEN',
        'Circuit breaker is open for tenant'
      );
    }

    if (input.violatesRule) {
      throw new ProdDomainError(
        400,
        'COMMUNITY_RULE_VIOLATION',
        input.violationReason ??
          `Draft violates ${input.platform} community rules for ${input.communityId}`
      );
    }

    const staleRefreshRequired =
      input.ruleCacheAgeHours > 24 || this.degradedTenants.has(tenantId);
    const latencyMs = Math.max(1, Math.round(performance.now() - start));

    const payload: CommunityRuleLintPayload = {
      contractVersion: 'internal.community_rule_linter.v1',
      ownerId: 'R12',
      crossRepoRefs: ['R24', 'R38'],
      platform: input.platform,
      communityId: input.communityId,
      violatesRule: false,
      ruleCacheAgeHours: input.ruleCacheAgeHours,
      staleRefreshRequired,
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: staleRefreshRequired ? 'REFRESH_QUEUED' : 'CLEARED',
        payload,
        degradedFallback: staleRefreshRequired,
        latencyMs,
      });
      return res.record;
    } catch (err) {
      this.circuitBreaker.recordFailure(tenantId);
      throw err;
    }
  }

  public async listLints(
    tenantId: string
  ): Promise<ProdEntityRecord<CommunityRuleLintPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getLint(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<CommunityRuleLintPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'COMMUNITY_LINT_NOT_FOUND',
        `Community rule lint "${id}" not found`
      );
    }
    if (
      rec.version === 1 &&
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F59',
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

  public async updateLint(
    tenantId: string,
    id: string,
    input: UpdateCommunityLintInput
  ): Promise<ProdEntityRecord<CommunityRuleLintPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.getLint(tenantId, id);
    const nextAge =
      input.ruleCacheAgeHours ?? existing.payload.ruleCacheAgeHours;
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: {
        ...existing.payload,
        ruleCacheAgeHours: nextAge,
        staleRefreshRequired: nextAge > 24,
      },
      degradedFallback: nextAge > 24,
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
    });
  }

  public async deleteLint(
    tenantId: string,
    id: string
  ): Promise<{ deleted: true; id: string }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    await this.repo.deleteEntity(tenantId, id);
    return { deleted: true, id };
  }

  public async streamLint(tenantId: string, id: string): Promise<string> {
    const rec = await this.getLint(tenantId, id);
    return formatSseEvent('community.lint.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      status: rec.status,
      platform: rec.payload.platform,
      staleRefreshRequired: rec.payload.staleRefreshRequired,
      version: rec.version,
    });
  }
}
