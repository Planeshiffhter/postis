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

export interface CompetitorSovPayload {
  contractVersion: 'internal.r37_competitor_sov.v1';
  ownerId: 'R12';
  crossRepoRefs: ['R37', 'R07', 'R38'];
  brandName: string;
  rivalHandles: string[];
  publicDataOnly: true;
  ingestionMode: 'OFFICIAL_API' | 'SCHEDULED_SCRAPER';
  shareOfVoicePct: number;
  createdByActorId: string;
}

export interface CreateCompetitorSovInput {
  idempotencyKey: string;
  brandName: string;
  rivalHandles: string[];
  publicDataOnly: boolean;
  scrapeBlocked?: boolean;
  shareOfVoicePct: number;
}

export interface UpdateCompetitorSovInput {
  expectedVersion: number;
  status: 'TRACKING' | 'OFFICIAL_API_FALLBACK' | 'PAUSED';
  shareOfVoicePct?: number;
}

@Injectable()
export class R12F55CompetitorSovService {
  private readonly repo: PostisPrismaEntityRepository<CompetitorSovPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch11PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<CompetitorSovPayload>(
      'R12-F55',
      'com.meridian.r12.competitor_share_of_voice_tracker.v1',
      () => db.postisCompetitorSovTrackersF55,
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

  public async createTracker(
    tenantId: string,
    actorId: string,
    input: CreateCompetitorSovInput
  ): Promise<ProdEntityRecord<CompetitorSovPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    if (this.circuitBreaker.isOpen(tenantId)) {
      throw new ProdDomainError(
        503,
        'CIRCUIT_BREAKER_OPEN',
        'Circuit breaker is open for tenant'
      );
    }

    if (!input.publicDataOnly) {
      throw new ProdDomainError(
        400,
        'PUBLIC_DATA_ONLY_REQUIRED',
        'Competitor share-of-voice tracking strictly allows public data only'
      );
    }

    if (input.rivalHandles.length > 50) {
      throw new ProdDomainError(
        400,
        'RIVAL_LIMIT_EXCEEDED',
        `Cannot track ${input.rivalHandles.length} rivals; maximum is 50 per brand`
      );
    }

    const useOfficialApi =
      Boolean(input.scrapeBlocked) || this.degradedTenants.has(tenantId);
    const latencyMs = Math.max(1, Math.round(performance.now() - start));
    const payload: CompetitorSovPayload = {
      contractVersion: 'internal.r37_competitor_sov.v1',
      ownerId: 'R12',
      crossRepoRefs: ['R37', 'R07', 'R38'],
      brandName: input.brandName,
      rivalHandles: input.rivalHandles,
      publicDataOnly: true,
      ingestionMode: useOfficialApi ? 'OFFICIAL_API' : 'SCHEDULED_SCRAPER',
      shareOfVoicePct: input.shareOfVoicePct,
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: useOfficialApi ? 'OFFICIAL_API_FALLBACK' : 'TRACKING',
        payload,
        degradedFallback: useOfficialApi,
        latencyMs,
      });
      return res.record;
    } catch (err) {
      this.circuitBreaker.recordFailure(tenantId);
      throw err;
    }
  }

  public async listTrackers(
    tenantId: string
  ): Promise<ProdEntityRecord<CompetitorSovPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getTracker(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<CompetitorSovPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'SOV_TRACKER_NOT_FOUND',
        `Competitor SOV tracker "${id}" not found`
      );
    }
    if (
      rec.version === 1 &&
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F55',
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

  public async updateTracker(
    tenantId: string,
    id: string,
    input: UpdateCompetitorSovInput
  ): Promise<ProdEntityRecord<CompetitorSovPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.getTracker(tenantId, id);
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: {
        ...existing.payload,
        shareOfVoicePct:
          input.shareOfVoicePct ?? existing.payload.shareOfVoicePct,
      },
      degradedFallback: input.status === 'OFFICIAL_API_FALLBACK',
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
    });
  }

  public async deleteTracker(
    tenantId: string,
    id: string
  ): Promise<{ deleted: true; id: string }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    await this.repo.deleteEntity(tenantId, id);
    return { deleted: true, id };
  }

  public async streamTracker(tenantId: string, id: string): Promise<string> {
    const rec = await this.getTracker(tenantId, id);
    return formatSseEvent('competitor.sov.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      status: rec.status,
      ingestionMode: rec.payload.ingestionMode,
      shareOfVoicePct: rec.payload.shareOfVoicePct,
      version: rec.version,
    });
  }
}
