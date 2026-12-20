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

export interface AbCreativeLabPayload {
  contractVersion: 'internal.r16_ab_lab.v1';
  ownerId: 'R12';
  crossRepoRefs: ['R16', 'R07', 'R38'];
  experimentKey: string;
  variantACtrPct: number;
  variantBCtrPct: number;
  sampleSize: number;
  bayesianMinSample: number;
  ctrLiftPct: number;
  winningVariant: 'A' | 'B' | null;
  createdByActorId: string;
}

export interface CreateAbLabInput {
  idempotencyKey: string;
  experimentKey: string;
  variantACtrPct: number;
  variantBCtrPct: number;
  sampleSize: number;
}

export interface UpdateAbLabInput {
  expectedVersion: number;
  status: 'RUNNING' | 'WINNER_DECLARED';
  sampleSize?: number;
  variantACtrPct?: number;
  variantBCtrPct?: number;
}

const BAYESIAN_MIN_SAMPLE = 100;

@Injectable()
export class R12F58AbCreativeLabService {
  private readonly repo: PostisPrismaEntityRepository<AbCreativeLabPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch12PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<AbCreativeLabPayload>(
      'R12-F58',
      'com.meridian.r12.ab_hook_thumbnail_timing_lab.v1',
      () => db.postisAbCreativeLabF58,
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

  public async createExperiment(
    tenantId: string,
    actorId: string,
    input: CreateAbLabInput
  ): Promise<ProdEntityRecord<AbCreativeLabPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    if (this.circuitBreaker.isOpen(tenantId)) {
      throw new ProdDomainError(
        503,
        'CIRCUIT_BREAKER_OPEN',
        'Circuit breaker is open for tenant'
      );
    }

    const base = Math.max(
      0.01,
      Math.min(input.variantACtrPct, input.variantBCtrPct)
    );
    const best = Math.max(input.variantACtrPct, input.variantBCtrPct);
    const ctrLiftPct = Math.round(((best - base) / base) * 1000) / 10;
    const ready = input.sampleSize >= BAYESIAN_MIN_SAMPLE;
    const winningVariant = ready
      ? input.variantBCtrPct >= input.variantACtrPct
        ? 'B'
        : 'A'
      : null;

    const latencyMs = Math.max(1, Math.round(performance.now() - start));
    const payload: AbCreativeLabPayload = {
      contractVersion: 'internal.r16_ab_lab.v1',
      ownerId: 'R12',
      crossRepoRefs: ['R16', 'R07', 'R38'],
      experimentKey: input.experimentKey,
      variantACtrPct: input.variantACtrPct,
      variantBCtrPct: input.variantBCtrPct,
      sampleSize: input.sampleSize,
      bayesianMinSample: BAYESIAN_MIN_SAMPLE,
      ctrLiftPct,
      winningVariant,
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: ready ? 'WINNER_DECLARED' : 'RUNNING',
        payload,
        degradedFallback: this.degradedTenants.has(tenantId),
        latencyMs,
      });
      return res.record;
    } catch (err) {
      this.circuitBreaker.recordFailure(tenantId);
      throw err;
    }
  }

  public async listExperiments(
    tenantId: string
  ): Promise<ProdEntityRecord<AbCreativeLabPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getExperiment(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<AbCreativeLabPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'AB_EXPERIMENT_NOT_FOUND',
        `A/B creative experiment "${id}" not found`
      );
    }
    if (
      rec.version === 1 &&
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F58',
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

  public async updateExperiment(
    tenantId: string,
    id: string,
    input: UpdateAbLabInput
  ): Promise<ProdEntityRecord<AbCreativeLabPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.getExperiment(tenantId, id);
    const nextSample = input.sampleSize ?? existing.payload.sampleSize;
    if (
      input.status === 'WINNER_DECLARED' &&
      nextSample < BAYESIAN_MIN_SAMPLE
    ) {
      throw new ProdDomainError(
        409,
        'INSUFFICIENT_BAYESIAN_SAMPLE',
        `Cannot declare winner with sampleSize=${nextSample}; Bayesian minimum is ${BAYESIAN_MIN_SAMPLE}`
      );
    }

    const a = input.variantACtrPct ?? existing.payload.variantACtrPct;
    const b = input.variantBCtrPct ?? existing.payload.variantBCtrPct;
    const winningVariant =
      input.status === 'WINNER_DECLARED' ? (b >= a ? 'B' : 'A') : null;

    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: {
        ...existing.payload,
        variantACtrPct: a,
        variantBCtrPct: b,
        sampleSize: nextSample,
        winningVariant,
      },
      degradedFallback: existing.degradedFallback,
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
    });
  }

  public async deleteExperiment(
    tenantId: string,
    id: string
  ): Promise<{ deleted: true; id: string }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    await this.repo.deleteEntity(tenantId, id);
    return { deleted: true, id };
  }

  public async streamExperiment(tenantId: string, id: string): Promise<string> {
    const rec = await this.getExperiment(tenantId, id);
    return formatSseEvent('ab.lab.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      status: rec.status,
      sampleSize: rec.payload.sampleSize,
      winningVariant: rec.payload.winningVariant,
      ctrLiftPct: rec.payload.ctrLiftPct,
      version: rec.version,
    });
  }
}
