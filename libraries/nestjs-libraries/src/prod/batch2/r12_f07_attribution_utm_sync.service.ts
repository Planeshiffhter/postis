import { createHash } from 'crypto';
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
} from '../batch1/batch1.repository';
import { Batch2PrismaClientLike } from './r12_f06_brand_voice_approval.service';

export interface AttributionUtmPayload {
  destinationUrl: string;
  taggedUrl: string;
  linkFingerprintSha256: string;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  utmContent?: string;
  r29TargetEndpoint: string;
  retryBackoffMs: number;
  createdByActorId: string;
}

export interface CreateAttributionUtmInput {
  idempotencyKey: string;
  destinationUrl: string;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  utmContent?: string;
  r29TargetEndpoint?: string;
}

export interface UpdateAttributionUtmInput {
  expectedVersion: number;
  status: 'DISPATCHED' | 'SYNCED_R29' | 'DEGRADED_OUTBOX' | 'FAILED';
}

@Injectable()
export class R12F07AttributionUtmSyncService {
  private readonly repo: PostisPrismaEntityRepository<AttributionUtmPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(200, 5);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch2PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<AttributionUtmPayload>(
      'R12-F07',
      'com.meridian.r12.attribution_utm_sync_with_r29.v1',
      () => db.postisCoreF07AttributionUtmSync,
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

  public async createUtmSync(
    tenantId: string,
    actorId: string,
    input: CreateAttributionUtmInput
  ): Promise<{
    record: ProdEntityRecord<AttributionUtmPayload>;
    deduplicated: boolean;
  }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const started = performance.now();

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(input.destinationUrl);
      if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
        throw new Error('Invalid protocol');
      }
    } catch {
      throw new ProdDomainError(
        400,
        'INVALID_DESTINATION_URL',
        'destinationUrl must be a valid http(s) URL'
      );
    }

    parsedUrl.searchParams.set(
      'utm_source',
      input.utmSource.trim().toLowerCase()
    );
    parsedUrl.searchParams.set(
      'utm_medium',
      input.utmMedium.trim().toLowerCase()
    );
    parsedUrl.searchParams.set(
      'utm_campaign',
      input.utmCampaign.trim().toLowerCase()
    );
    if (input.utmContent?.trim()) {
      parsedUrl.searchParams.set(
        'utm_content',
        input.utmContent.trim().toLowerCase()
      );
    }

    const taggedUrl = parsedUrl.toString();
    const linkFingerprintSha256 = createHash('sha256')
      .update(`${tenantId}|${taggedUrl}`, 'utf8')
      .digest('hex');

    const degraded = this.isTenantDegraded(tenantId);
    const measuredLatencyMs = Math.max(
      1,
      Math.round(performance.now() - started)
    );

    return this.repo.createIdempotent({
      tenantId,
      idempotencyKey: input.idempotencyKey.trim(),
      status: degraded ? 'DEGRADED_OUTBOX' : 'DISPATCHED',
      payload: {
        destinationUrl: input.destinationUrl,
        taggedUrl,
        linkFingerprintSha256,
        utmSource: input.utmSource.trim().toLowerCase(),
        utmMedium: input.utmMedium.trim().toLowerCase(),
        utmCampaign: input.utmCampaign.trim().toLowerCase(),
        utmContent: input.utmContent?.trim().toLowerCase(),
        r29TargetEndpoint:
          input.r29TargetEndpoint?.trim() ||
          'https://r29.internal/v1/attribution',
        retryBackoffMs: degraded ? 1500 : 0,
        createdByActorId: actorId,
      },
      degradedFallback: degraded,
      latencyMs: measuredLatencyMs,
      quotaCost: 1,
    });
  }

  public listUtmSyncs(
    tenantId: string
  ): Promise<ProdEntityRecord<AttributionUtmPayload>[]> {
    return this.repo.listByTenant(tenantId);
  }

  public async getUtmSync(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<AttributionUtmPayload>> {
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'UTM_SYNC_NOT_FOUND',
        `UTM sync "${id}" not found`
      );
    }
    return rec;
  }

  public async streamProgress(tenantId: string, id: string): Promise<string> {
    const rec = await this.getUtmSync(tenantId, id);
    return (
      formatSseEvent('progress', {
        featureId: 'R12-F07',
        entityId: rec.id,
        status: rec.status,
        taggedUrl: rec.payload.taggedUrl,
      }) +
      formatSseEvent('done', { entityId: rec.id, checksum: rec.auditChecksum })
    );
  }

  public async updateUtmSync(
    tenantId: string,
    id: string,
    input: UpdateAttributionUtmInput
  ): Promise<ProdEntityRecord<AttributionUtmPayload>> {
    const started = performance.now();
    const existing = await this.getUtmSync(tenantId, id);
    const measuredLatencyMs = Math.max(
      1,
      Math.round(performance.now() - started)
    );
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: existing.payload,
      degradedFallback: this.isTenantDegraded(tenantId),
      latencyMs: measuredLatencyMs,
    });
  }

  public deleteUtmSync(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    return this.repo.deleteEntity(tenantId, id);
  }
}
