import { createHmac } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { performance } from 'perf_hooks';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { getValidatedSigningSecret } from '@gitroom/nestjs-libraries/security/postis-env';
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

export interface PaidBoostTriggerPayload {
  contractVersion: 'internal.paid_boost_trigger.v1';
  ownerId: 'R12';
  crossRepoRefs: ['R03', 'R07', 'R38'];
  postId: string;
  adNetwork: 'meta' | 'linkedin';
  engagementRatePct: number;
  requestedDailySpendUsd: number;
  hardDailyCapUsd: number;
  r03WebhookSignatureHex: string;
  createdByActorId: string;
}

export interface CreatePaidBoostInput {
  idempotencyKey: string;
  postId: string;
  adNetwork: 'meta' | 'linkedin';
  engagementRatePct: number;
  requestedDailySpendUsd: number;
  hardDailyCapUsd: number;
}

export interface UpdatePaidBoostInput {
  expectedVersion: number;
  status: 'ARMED' | 'BOOSTED' | 'PAUSED_CAP';
  requestedDailySpendUsd?: number;
}

@Injectable()
export class R12F54PaidBoostTriggerService {
  private readonly repo: PostisPrismaEntityRepository<PaidBoostTriggerPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch11PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<PaidBoostTriggerPayload>(
      'R12-F54',
      'com.meridian.r12.paid_boost_organic_winner_trigger.v1',
      () => db.postisPaidBoostTriggersF54,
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

  public async createTrigger(
    tenantId: string,
    actorId: string,
    input: CreatePaidBoostInput
  ): Promise<ProdEntityRecord<PaidBoostTriggerPayload>> {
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
        'PAID_BOOST_DEGRADED_FAIL_CLOSED',
        'Paid boost trigger fails closed while degraded to prevent runaway spend'
      );
    }

    if (input.requestedDailySpendUsd > input.hardDailyCapUsd) {
      throw new ProdDomainError(
        400,
        'SPEND_CAP_EXCEEDED',
        `Requested daily spend $${input.requestedDailySpendUsd} exceeds hard daily cap $${input.hardDailyCapUsd}`
      );
    }

    const r03WebhookSignatureHex = createHmac(
      'sha256',
      getValidatedSigningSecret()
    )
      .update(
        `${tenantId}|${input.postId}|${input.adNetwork}|${input.requestedDailySpendUsd}`
      )
      .digest('hex');

    const latencyMs = Math.max(1, Math.round(performance.now() - start));
    const payload: PaidBoostTriggerPayload = {
      contractVersion: 'internal.paid_boost_trigger.v1',
      ownerId: 'R12',
      crossRepoRefs: ['R03', 'R07', 'R38'],
      postId: input.postId,
      adNetwork: input.adNetwork,
      engagementRatePct: input.engagementRatePct,
      requestedDailySpendUsd: input.requestedDailySpendUsd,
      hardDailyCapUsd: input.hardDailyCapUsd,
      r03WebhookSignatureHex,
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: input.engagementRatePct >= 4.0 ? 'BOOSTED' : 'ARMED',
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

  public async listTriggers(
    tenantId: string
  ): Promise<ProdEntityRecord<PaidBoostTriggerPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getTrigger(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<PaidBoostTriggerPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'BOOST_TRIGGER_NOT_FOUND',
        `Paid boost trigger "${id}" not found`
      );
    }
    if (
      rec.version === 1 &&
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F54',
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

  public async updateTrigger(
    tenantId: string,
    id: string,
    input: UpdatePaidBoostInput
  ): Promise<ProdEntityRecord<PaidBoostTriggerPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.getTrigger(tenantId, id);
    const nextSpend =
      input.requestedDailySpendUsd ?? existing.payload.requestedDailySpendUsd;
    if (nextSpend > existing.payload.hardDailyCapUsd) {
      throw new ProdDomainError(
        400,
        'SPEND_CAP_EXCEEDED',
        `Requested daily spend $${nextSpend} exceeds hard daily cap $${existing.payload.hardDailyCapUsd}`
      );
    }
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: {
        ...existing.payload,
        requestedDailySpendUsd: nextSpend,
      },
      degradedFallback: input.status === 'PAUSED_CAP',
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
    });
  }

  public async deleteTrigger(
    tenantId: string,
    id: string
  ): Promise<{ deleted: true; id: string }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    await this.repo.deleteEntity(tenantId, id);
    return { deleted: true, id };
  }

  public async streamTrigger(tenantId: string, id: string): Promise<string> {
    const rec = await this.getTrigger(tenantId, id);
    return formatSseEvent('paid.boost.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      status: rec.status,
      adNetwork: rec.payload.adNetwork,
      requestedDailySpendUsd: rec.payload.requestedDailySpendUsd,
      hardDailyCapUsd: rec.payload.hardDailyCapUsd,
      version: rec.version,
    });
  }
}
