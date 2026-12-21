import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { performance } from 'node:perf_hooks';
import { PrismaService } from '../../database/prisma/prisma.service';
import {
  buildCloudEvent,
  formatSseEvent,
  PostisPrismaEntityRepository,
  ProdDomainError,
  ProdEntityRecord,
  TenantCircuitBreaker,
  TenantRateLimiter,
} from '../batch1/batch1.repository';
import { Batch16PrismaClientLike } from './r12_f76_best_time_ml.service';

export type OpenWeightStatus =
  | 'APPROVED_COMMERCIAL'
  | 'BENCHMARK_ACTIVE'
  | 'DEPRECATED';

export interface OpenWeightRegistryPayload {
  contractVersion: 'internal.core.v1';
  ownerId: 'R12';
  modelName: string;
  weightLicense: string;
  modality: string;
  vramGb: number;
  monthlyRequests: number;
  estimatedMonthlyCostUsd: number;
  registryDigestSha256: string;
  createdByActorId: string;
  cloudEventId: string;
}

export interface CreateOpenWeightRegistryInput {
  idempotencyKey: string;
  modelName: string;
  weightLicense: string;
  modality: string;
  vramGb: number;
  monthlyRequests: number;
  costPer1kReqUsd: number;
}

export interface UpdateOpenWeightRegistryInput {
  expectedVersion: number;
  status: OpenWeightStatus;
}

const QUARANTINED_MODELS = [
  'timesfm 3.0',
  'moirai 2.0',
  'llama 4 multimodal',
];

@Injectable()
export class R12F79OpenWeightRegistryService {
  private readonly repo: PostisPrismaEntityRepository<OpenWeightRegistryPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch16PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<OpenWeightRegistryPayload>(
      'R12-F79',
      'com.meridian.r12.open_weight_model_registry.v1',
      () => db.postisOpenWeightRegistryF79,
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

  public async registerModel(
    tenantId: string,
    actorId: string,
    input: CreateOpenWeightRegistryInput
  ): Promise<{
    record: ProdEntityRecord<OpenWeightRegistryPayload>;
    deduplicated: boolean;
  }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const started = performance.now();

    const lowerModel = input.modelName.trim().toLowerCase();
    const isQuarantinedModel = QUARANTINED_MODELS.some((m) =>
      lowerModel.includes(m)
    );
    const isNonCommercial =
      input.weightLicense.toLowerCase().includes('nc') ||
      input.weightLicense.toLowerCase().includes('non-commercial') ||
      input.weightLicense.toLowerCase().includes('eu restriction');

    if (isQuarantinedModel || isNonCommercial) {
      throw new ProdDomainError(
        403,
        'LICENSE_QUARANTINED_MODEL',
        `Model "${input.modelName}" (${input.weightLicense}) is quarantined from commercial production use`
      );
    }

    const estimatedMonthlyCostUsd = Number(
      ((input.monthlyRequests / 1000) * input.costPer1kReqUsd).toFixed(2)
    );
    const degraded = this.isTenantDegraded(tenantId);
    const status: OpenWeightStatus = 'APPROVED_COMMERCIAL';

    const registryDigestSha256 = createHash('sha256')
      .update(`${input.modelName}|${input.weightLicense}|${input.vramGb}|${estimatedMonthlyCostUsd}`)
      .digest('hex');

    const cloudEvent = buildCloudEvent({
      type: 'com.meridian.r12.open_weight_model_registry.v1',
      source: `/tenants/${tenantId}/open-weight-registry`,
      subject: input.idempotencyKey,
      tenantId,
      data: {
        modelName: input.modelName,
        weightLicense: input.weightLicense,
        estimatedMonthlyCostUsd,
      },
    });

    const payload: OpenWeightRegistryPayload = {
      contractVersion: 'internal.core.v1',
      ownerId: 'R12',
      modelName: input.modelName,
      weightLicense: input.weightLicense,
      modality: input.modality,
      vramGb: input.vramGb,
      monthlyRequests: input.monthlyRequests,
      estimatedMonthlyCostUsd,
      registryDigestSha256,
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

  public listModels(
    tenantId: string
  ): Promise<ProdEntityRecord<OpenWeightRegistryPayload>[]> {
    return this.repo.listByTenant(tenantId);
  }

  public getModel(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<OpenWeightRegistryPayload>> {
    return this.repo.getById(tenantId, id);
  }

  public async updateModel(
    tenantId: string,
    id: string,
    input: UpdateOpenWeightRegistryInput
  ): Promise<ProdEntityRecord<OpenWeightRegistryPayload>> {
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

  public deleteModel(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamModel(tenantId: string, id: string): Promise<string> {
    const rec = await this.repo.getById(tenantId, id);
    return (
      formatSseEvent('open_weight.audited', {
        id: rec.id,
        modelName: rec.payload.modelName,
        weightLicense: rec.payload.weightLicense,
        estimatedMonthlyCostUsd: rec.payload.estimatedMonthlyCostUsd,
      }) + formatSseEvent('done', { id: rec.id, checksum: rec.auditChecksum })
    );
  }
}
