import { createHash } from 'node:crypto';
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

export interface Batch11PrismaClientLike {
  postisEvergreenRecycleQueueF51: PrismaModelDelegate;
  postisClaimTruthGuardsF52: PrismaModelDelegate;
  postisCrdtCalendarSessionsF53: PrismaModelDelegate;
  postisPaidBoostTriggersF54: PrismaModelDelegate;
  postisCompetitorSovTrackersF55: PrismaModelDelegate;
  postisTenantQuotaLedger: PrismaQuotaLedgerDelegate;
}

export interface EvergreenRecyclePayload {
  contractVersion: 'internal.evergreen_queue.v1';
  ownerId: 'R12';
  crossRepoRefs: ['R07', 'R38'];
  sourcePostId: string;
  dedupeHashSha256: string;
  cooldownDays: number;
  r38FreshRewriteApplied: boolean;
  duplicatePenalties: number;
  createdByActorId: string;
}

export interface CreateEvergreenRecycleInput {
  idempotencyKey: string;
  sourcePostId: string;
  contentText: string;
  cooldownDays: number;
  r38FreshRewriteApplied: boolean;
}

export interface UpdateEvergreenRecycleInput {
  expectedVersion: number;
  status: 'SCHEDULED' | 'RECYCLED' | 'COOLDOWN_HOLD';
  cooldownDays?: number;
}

@Injectable()
export class R12F51EvergreenRecycleService {
  private readonly repo: PostisPrismaEntityRepository<EvergreenRecyclePayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch11PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<EvergreenRecyclePayload>(
      'R12-F51',
      'com.meridian.r12.evergreen_content_recycling_queue.v1',
      () => db.postisEvergreenRecycleQueueF51,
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

  public async createEntry(
    tenantId: string,
    actorId: string,
    input: CreateEvergreenRecycleInput
  ): Promise<ProdEntityRecord<EvergreenRecyclePayload>> {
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
        'EVERGREEN_QUEUE_DEGRADED_FAIL_CLOSED',
        'Evergreen recycling queue fails closed while degraded'
      );
    }

    if (input.cooldownDays < 30) {
      throw new ProdDomainError(
        400,
        'COOLDOWN_BELOW_30_DAYS',
        `Evergreen recycle cooldown ${input.cooldownDays}d is below required 30d minimum`
      );
    }

    const dedupeHashSha256 = createHash('sha256')
      .update(`${tenantId}|${input.contentText.trim().toLowerCase()}`)
      .digest('hex');

    const latencyMs = Math.max(1, Math.round(performance.now() - start));
    const payload: EvergreenRecyclePayload = {
      contractVersion: 'internal.evergreen_queue.v1',
      ownerId: 'R12',
      crossRepoRefs: ['R07', 'R38'],
      sourcePostId: input.sourcePostId,
      dedupeHashSha256,
      cooldownDays: input.cooldownDays,
      r38FreshRewriteApplied: input.r38FreshRewriteApplied,
      duplicatePenalties: 0,
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: 'SCHEDULED',
        payload,
        degradedFallback: false,
        latencyMs,
      });
      return res.record;
    } catch (err) {
      this.circuitBreaker.recordFailure(tenantId);
      throw err;
    }
  }

  public async listEntries(
    tenantId: string
  ): Promise<ProdEntityRecord<EvergreenRecyclePayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getEntry(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<EvergreenRecyclePayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'EVERGREEN_ENTRY_NOT_FOUND',
        `Evergreen queue entry "${id}" not found`
      );
    }
    if (
      rec.version === 1 &&
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F51',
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

  public async updateEntry(
    tenantId: string,
    id: string,
    input: UpdateEvergreenRecycleInput
  ): Promise<ProdEntityRecord<EvergreenRecyclePayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.getEntry(tenantId, id);
    const nextCooldown = input.cooldownDays ?? existing.payload.cooldownDays;
    if (nextCooldown < 30) {
      throw new ProdDomainError(
        400,
        'COOLDOWN_BELOW_30_DAYS',
        `Evergreen recycle cooldown ${nextCooldown}d is below required 30d minimum`
      );
    }
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: {
        ...existing.payload,
        cooldownDays: nextCooldown,
      },
      degradedFallback: input.status === 'COOLDOWN_HOLD',
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
    });
  }

  public async deleteEntry(
    tenantId: string,
    id: string
  ): Promise<{ deleted: true; id: string }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    await this.repo.deleteEntity(tenantId, id);
    return { deleted: true, id };
  }

  public async streamEntry(tenantId: string, id: string): Promise<string> {
    const rec = await this.getEntry(tenantId, id);
    return formatSseEvent('evergreen.queue.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      status: rec.status,
      cooldownDays: rec.payload.cooldownDays,
      duplicatePenalties: rec.payload.duplicatePenalties,
      version: rec.version,
    });
  }
}
