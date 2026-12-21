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

export interface CulturalAdaptationPayload {
  contractVersion: 'internal.cultural_adapt_646.v1';
  ownerId: 'R12';
  crossRepoRefs: ['R02', 'R38'];
  campaignKey: string;
  targetLocales: string[];
  maxSupportedLocales: 646;
  idiomRiskScore: number;
  nativeReviewRequired: boolean;
  timezoneSlotCount: number;
  createdByActorId: string;
}

export interface CreateCulturalAdaptationInput {
  idempotencyKey: string;
  campaignKey: string;
  targetLocales: string[];
  idiomRiskScore: number;
  timezoneSlotCount?: number;
}

export interface UpdateCulturalAdaptationInput {
  expectedVersion: number;
  status: 'ADAPTED' | 'NATIVE_REVIEW_REQUIRED' | 'APPROVED';
}

const BCP47_REGEX = /^[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|\d{3}))?$/;

@Injectable()
export class R12F60CulturalAdaptationService {
  private readonly repo: PostisPrismaEntityRepository<CulturalAdaptationPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch12PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<CulturalAdaptationPayload>(
      'R12-F60',
      'com.meridian.r12.646_locale_cultural_adaptation_engine.v1',
      () => db.postisCulturalAdaptationsF60,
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

  public async createAdaptation(
    tenantId: string,
    actorId: string,
    input: CreateCulturalAdaptationInput
  ): Promise<ProdEntityRecord<CulturalAdaptationPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    if (this.circuitBreaker.isOpen(tenantId)) {
      throw new ProdDomainError(
        503,
        'CIRCUIT_BREAKER_OPEN',
        'Circuit breaker is open for tenant'
      );
    }

    if (input.targetLocales.length > 646) {
      throw new ProdDomainError(
        400,
        'LOCALE_CAP_EXCEEDED',
        `Requested ${input.targetLocales.length} locales; maximum supported is 646`
      );
    }

    const bad = input.targetLocales.find((loc) => !BCP47_REGEX.test(loc));
    if (bad) {
      throw new ProdDomainError(
        400,
        'INVALID_BCP47_LOCALE',
        `Invalid BCP-47 locale identifier "${bad}"`
      );
    }

    const nativeReviewRequired =
      input.idiomRiskScore >= 0.4 || this.degradedTenants.has(tenantId);
    const latencyMs = Math.max(1, Math.round(performance.now() - start));

    const payload: CulturalAdaptationPayload = {
      contractVersion: 'internal.cultural_adapt_646.v1',
      ownerId: 'R12',
      crossRepoRefs: ['R02', 'R38'],
      campaignKey: input.campaignKey,
      targetLocales: input.targetLocales,
      maxSupportedLocales: 646,
      idiomRiskScore: input.idiomRiskScore,
      nativeReviewRequired,
      timezoneSlotCount:
        input.timezoneSlotCount ?? Math.max(1, input.targetLocales.length),
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: nativeReviewRequired ? 'NATIVE_REVIEW_REQUIRED' : 'ADAPTED',
        payload,
        degradedFallback: nativeReviewRequired,
        latencyMs,
      });
      return res.record;
    } catch (err) {
      this.circuitBreaker.recordFailure(tenantId);
      throw err;
    }
  }

  public async listAdaptations(
    tenantId: string
  ): Promise<ProdEntityRecord<CulturalAdaptationPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getAdaptation(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<CulturalAdaptationPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'CULTURAL_ADAPTATION_NOT_FOUND',
        `Cultural adaptation "${id}" not found`
      );
    }
    if (
      rec.version === 1 &&
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F60',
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

  public async updateAdaptation(
    tenantId: string,
    id: string,
    input: UpdateCulturalAdaptationInput
  ): Promise<ProdEntityRecord<CulturalAdaptationPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.getAdaptation(tenantId, id);
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: {
        ...existing.payload,
        nativeReviewRequired:
          input.status === 'NATIVE_REVIEW_REQUIRED'
            ? true
            : existing.payload.nativeReviewRequired,
      },
      degradedFallback: input.status === 'NATIVE_REVIEW_REQUIRED',
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
    });
  }

  public async deleteAdaptation(
    tenantId: string,
    id: string
  ): Promise<{ deleted: true; id: string }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    await this.repo.deleteEntity(tenantId, id);
    return { deleted: true, id };
  }

  public async streamAdaptation(tenantId: string, id: string): Promise<string> {
    const rec = await this.getAdaptation(tenantId, id);
    return formatSseEvent('cultural.adapt.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      status: rec.status,
      localeCount: rec.payload.targetLocales.length,
      nativeReviewRequired: rec.payload.nativeReviewRequired,
      version: rec.version,
    });
  }
}
