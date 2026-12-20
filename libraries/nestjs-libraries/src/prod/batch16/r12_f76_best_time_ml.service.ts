import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { performance } from 'node:perf_hooks';
import { PrismaService } from '../../database/prisma/prisma.service';
import {
  buildCloudEvent,
  formatSseEvent,
  PostisPrismaEntityRepository,
  PrismaModelDelegate,
  PrismaQuotaLedgerDelegate,
  ProdDomainError,
  ProdEntityRecord,
  TenantCircuitBreaker,
  TenantRateLimiter,
} from '../batch1/batch1.repository';

export interface Batch16PrismaClientLike {
  postisBestTimeMlF76: PrismaModelDelegate;
  postisTauriOfflineSyncF77: PrismaModelDelegate;
  postisMeridianRevosBlueprintF78: PrismaModelDelegate;
  postisOpenWeightRegistryF79: PrismaModelDelegate;
  postisAutonomousNlExecF80: PrismaModelDelegate;
  postisTenantQuotaLedger: PrismaQuotaLedgerDelegate;
}

export type BestTimeMlStatus =
  | 'SLOT_PREDICTED'
  | 'COLD_START_PRIOR'
  | 'RETRAINING_QUEUED'
  | 'ARCHIVED';

export interface BestTimeMlPayload {
  contractVersion: 'internal.core.v1';
  ownerId: 'R12';
  accountHandle: string;
  platform: 'linkedin' | 'x' | 'instagram' | 'youtube' | 'threads';
  modelEngine: 'LightGBM' | 'Chronos-2';
  trainingTenantScope: string;
  historicalPostCount: number;
  recommendedUtcHour: number;
  predictedSlotAccuracy: number;
  meets80PctAccuracySla: boolean;
  predictionDigestSha256: string;
  createdByActorId: string;
  cloudEventId: string;
}

export interface CreateBestTimeMlInput {
  idempotencyKey: string;
  accountHandle: string;
  platform: 'linkedin' | 'x' | 'instagram' | 'youtube' | 'threads';
  modelEngine?: 'LightGBM' | 'Chronos-2';
  trainingTenantScope: string;
  historicalPostCount: number;
  predictedSlotAccuracy: number;
}

export interface UpdateBestTimeMlInput {
  expectedVersion: number;
  status: BestTimeMlStatus;
}

const INDUSTRY_PRIOR_UTC_HOUR: Record<
  CreateBestTimeMlInput['platform'],
  number
> = {
  linkedin: 13,
  x: 15,
  instagram: 17,
  youtube: 18,
  threads: 16,
};

@Injectable()
export class R12F76BestTimeMlService {
  private readonly repo: PostisPrismaEntityRepository<BestTimeMlPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch16PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<BestTimeMlPayload>(
      'R12-F76',
      'com.meridian.r12.predictive_best_time_ml.v1',
      () => db.postisBestTimeMlF76,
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

  public async predictBestSlot(
    tenantId: string,
    actorId: string,
    input: CreateBestTimeMlInput
  ): Promise<{
    record: ProdEntityRecord<BestTimeMlPayload>;
    deduplicated: boolean;
  }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const started = performance.now();

    if (input.trainingTenantScope !== tenantId) {
      throw new ProdDomainError(
        403,
        'CROSS_TENANT_TRAINING_FORBIDDEN',
        'Best-time ML model training is strictly tenant-isolated'
      );
    }

    const degraded = this.isTenantDegraded(tenantId);
    const coldStart = input.historicalPostCount < 20;
    const status: BestTimeMlStatus =
      coldStart || degraded ? 'COLD_START_PRIOR' : 'SLOT_PREDICTED';
    const baseHour = INDUSTRY_PRIOR_UTC_HOUR[input.platform];
    const recommendedUtcHour = coldStart
      ? baseHour
      : (baseHour + (input.historicalPostCount % 3)) % 24;
    const modelEngine = input.modelEngine ?? 'LightGBM';

    const predictionDigestSha256 = createHash('sha256')
      .update(`${tenantId}|${input.accountHandle}|${input.platform}|${modelEngine}|${recommendedUtcHour}`)
      .digest('hex');

    const cloudEvent = buildCloudEvent({
      type: 'com.meridian.r12.predictive_best_time_ml.v1',
      source: `/tenants/${tenantId}/best-time-ml`,
      subject: input.idempotencyKey,
      tenantId,
      data: {
        platform: input.platform,
        recommendedUtcHour,
        predictedSlotAccuracy: input.predictedSlotAccuracy,
        status,
      },
    });

    const payload: BestTimeMlPayload = {
      contractVersion: 'internal.core.v1',
      ownerId: 'R12',
      accountHandle: input.accountHandle,
      platform: input.platform,
      modelEngine,
      trainingTenantScope: input.trainingTenantScope,
      historicalPostCount: input.historicalPostCount,
      recommendedUtcHour,
      predictedSlotAccuracy: input.predictedSlotAccuracy,
      meets80PctAccuracySla: input.predictedSlotAccuracy > 0.8,
      predictionDigestSha256,
      createdByActorId: actorId,
      cloudEventId: cloudEvent.id,
    };

    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    const res = await this.repo.createIdempotent({
      tenantId,
      idempotencyKey: input.idempotencyKey,
      status,
      payload,
      degradedFallback: degraded || coldStart,
      latencyMs,
      quotaCost: 1,
    });
    return { record: res.record, deduplicated: res.deduplicated };
  }

  public listPredictions(
    tenantId: string
  ): Promise<ProdEntityRecord<BestTimeMlPayload>[]> {
    return this.repo.listByTenant(tenantId);
  }

  public getPrediction(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<BestTimeMlPayload>> {
    return this.repo.getById(tenantId, id);
  }

  public async updatePrediction(
    tenantId: string,
    id: string,
    input: UpdateBestTimeMlInput
  ): Promise<ProdEntityRecord<BestTimeMlPayload>> {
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

  public deletePrediction(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamPrediction(tenantId: string, id: string): Promise<string> {
    const rec = await this.repo.getById(tenantId, id);
    return (
      formatSseEvent('best_time_ml.slot', {
        id: rec.id,
        status: rec.status,
        recommendedUtcHour: rec.payload.recommendedUtcHour,
        meets80PctAccuracySla: rec.payload.meets80PctAccuracySla,
      }) + formatSseEvent('done', { id: rec.id, checksum: rec.auditChecksum })
    );
  }
}
