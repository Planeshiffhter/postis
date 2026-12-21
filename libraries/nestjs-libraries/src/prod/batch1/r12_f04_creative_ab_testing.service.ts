import { createHmac } from 'crypto';
import { Injectable } from '@nestjs/common';
import { performance } from 'perf_hooks';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { getValidatedAuditSecret } from '@gitroom/nestjs-libraries/security/postis-env';
import {
  Batch1PrismaClientLike,
  formatSseEvent,
  PostisPrismaEntityRepository,
  ProdDomainError,
  ProdEntityRecord,
  TenantCircuitBreaker,
  TenantRateLimiter,
} from './batch1.repository';

export interface CreativeVariant {
  variantId: string;
  headline: string;
  weight: number;
  impressions: number;
  conversions: number;
  paused?: boolean;
}

export interface CreativeAbExperimentPayload {
  experimentName: string;
  variants: CreativeVariant[];
  evaluatedVariants: Array<{
    variantId: string;
    conversionRate: number;
    eligible: boolean;
  }>;
  leadingVariantId: string;
  liftPercent: number;
  confidencePercent: number;
  createdByActorId: string;
}

export interface CreateAbExperimentInput {
  idempotencyKey: string;
  experimentName: string;
  variants: Array<{
    variantId: string;
    headline: string;
    weight: number;
    impressions?: number;
    conversions?: number;
    paused?: boolean;
  }>;
}

export interface UpdateAbExperimentInput {
  expectedVersion: number;
  status?: 'RUNNING' | 'PAUSED' | 'CONCLUDED';
  variants?: CreativeVariant[];
}

function evaluateVariantsNonShortCircuit(variants: CreativeVariant[]): {
  evaluatedVariants: Array<{
    variantId: string;
    conversionRate: number;
    eligible: boolean;
  }>;
  leadingVariantId: string;
  liftPercent: number;
  confidencePercent: number;
} {
  const evaluatedVariants: Array<{
    variantId: string;
    conversionRate: number;
    eligible: boolean;
  }> = [];

  for (const v of variants) {
    const rate = v.impressions > 0 ? v.conversions / v.impressions : 0;
    evaluatedVariants.push({
      variantId: v.variantId,
      conversionRate: Number(rate.toFixed(4)),
      eligible: !v.paused && v.weight > 0,
    });
  }

  const eligibleSorted = evaluatedVariants
    .filter((v) => v.eligible)
    .sort((a, b) => b.conversionRate - a.conversionRate);

  const leader = eligibleSorted[0] ?? evaluatedVariants[0];
  const baseline = eligibleSorted[eligibleSorted.length - 1] ?? leader;
  const liftPercent =
    baseline.conversionRate > 0
      ? Number(
          (
            ((leader.conversionRate - baseline.conversionRate) /
              baseline.conversionRate) *
            100
          ).toFixed(2)
        )
      : 0;

  const totalImpressions = variants.reduce((s, v) => s + v.impressions, 0);
  const confidencePercent =
    totalImpressions >= 200
      ? Math.min(99, Math.round(70 + Math.min(29, Math.abs(liftPercent))))
      : Math.min(65, Math.round((totalImpressions / 200) * 65));

  return {
    evaluatedVariants,
    leadingVariantId: leader.variantId,
    liftPercent,
    confidencePercent,
  };
}

@Injectable()
export class R12F04CreativeAbTestingService {
  private readonly repo: PostisPrismaEntityRepository<CreativeAbExperimentPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch1PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<CreativeAbExperimentPayload>(
      'R12-F04',
      'com.meridian.r12.r16_creative_variant_a_b_testing.v1',
      () => db.postisCoreF04CreativeAbExperiment,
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

  public async createExperiment(
    tenantId: string,
    actorId: string,
    input: CreateAbExperimentInput
  ): Promise<{
    record: ProdEntityRecord<CreativeAbExperimentPayload>;
    deduplicated: boolean;
  }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const started = performance.now();

    const normalizedVariants: CreativeVariant[] = input.variants.map((v) => ({
      variantId: v.variantId.trim(),
      headline: v.headline.trim(),
      weight: v.weight,
      impressions: Math.max(0, v.impressions ?? 0),
      conversions: Math.max(0, v.conversions ?? 0),
      paused: Boolean(v.paused),
    }));

    const totalWeight = normalizedVariants
      .filter((v) => !v.paused)
      .reduce((sum, v) => sum + v.weight, 0);
    if (totalWeight <= 0) {
      throw new ProdDomainError(
        400,
        'ZERO_ELIGIBLE_WEIGHT',
        'At least one active variant must have positive traffic weight'
      );
    }

    const degraded = this.isTenantDegraded(tenantId);
    const evaluation = evaluateVariantsNonShortCircuit(normalizedVariants);
    const measuredLatencyMs = Math.max(
      1,
      Math.round(performance.now() - started)
    );

    return this.repo.createIdempotent({
      tenantId,
      idempotencyKey: input.idempotencyKey.trim(),
      status: degraded ? 'DEGRADED_LOCAL_SPLIT' : 'RUNNING',
      payload: {
        experimentName: input.experimentName.trim(),
        variants: normalizedVariants,
        ...evaluation,
        createdByActorId: actorId,
      },
      degradedFallback: degraded,
      latencyMs: measuredLatencyMs,
      quotaCost: 1,
    });
  }

  public async assignVariant(
    tenantId: string,
    experimentId: string,
    subjectId: string
  ): Promise<{ variantId: string; bucket: number; degradedFallback: boolean }> {
    const exp = await this.getExperiment(tenantId, experimentId);
    const eligible = exp.payload.variants.filter(
      (v) => !v.paused && v.weight > 0
    );
    if (eligible.length === 0) {
      throw new ProdDomainError(
        409,
        'NO_ELIGIBLE_VARIANTS',
        'No active variants available for assignment'
      );
    }

    const digest = createHmac('sha256', getValidatedAuditSecret())
      .update(`${tenantId}:${experimentId}:${subjectId.trim()}`, 'utf8')
      .digest();
    const bucket = digest.readUInt32BE(0) % 10000;

    const totalWeight = eligible.reduce((s, v) => s + v.weight, 0);
    let cursor = 0;
    for (const v of eligible) {
      cursor += (v.weight / totalWeight) * 10000;
      if (bucket < cursor) {
        return {
          variantId: v.variantId,
          bucket,
          degradedFallback: this.isTenantDegraded(tenantId),
        };
      }
    }

    return {
      variantId: eligible[eligible.length - 1].variantId,
      bucket,
      degradedFallback: this.isTenantDegraded(tenantId),
    };
  }

  public listExperiments(
    tenantId: string
  ): Promise<ProdEntityRecord<CreativeAbExperimentPayload>[]> {
    return this.repo.listByTenant(tenantId);
  }

  public async getExperiment(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<CreativeAbExperimentPayload>> {
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'EXPERIMENT_NOT_FOUND',
        `Experiment "${id}" not found`
      );
    }
    return rec;
  }

  public async streamProgress(tenantId: string, id: string): Promise<string> {
    const rec = await this.getExperiment(tenantId, id);
    return (
      formatSseEvent('progress', {
        featureId: 'R12-F04',
        entityId: rec.id,
        leadingVariantId: rec.payload.leadingVariantId,
        liftPercent: rec.payload.liftPercent,
        confidencePercent: rec.payload.confidencePercent,
      }) +
      formatSseEvent('done', { entityId: rec.id, checksum: rec.auditChecksum })
    );
  }

  public async updateExperiment(
    tenantId: string,
    id: string,
    input: UpdateAbExperimentInput
  ): Promise<ProdEntityRecord<CreativeAbExperimentPayload>> {
    const started = performance.now();
    const existing = await this.getExperiment(tenantId, id);
    const nextVariants = input.variants ?? existing.payload.variants;
    const evaluation = evaluateVariantsNonShortCircuit(nextVariants);
    const measuredLatencyMs = Math.max(
      1,
      Math.round(performance.now() - started)
    );

    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status ?? existing.status,
      payload: {
        ...existing.payload,
        variants: nextVariants,
        ...evaluation,
      },
      degradedFallback: this.isTenantDegraded(tenantId),
      latencyMs: measuredLatencyMs,
    });
  }

  public deleteExperiment(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    return this.repo.deleteEntity(tenantId, id);
  }

  public getQuotaConsumed(tenantId: string): Promise<number> {
    return this.repo.getQuotaConsumed(tenantId);
  }
}
