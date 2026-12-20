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
import { Batch15PrismaClientLike } from './r12_f71_utm_taxonomy.service';

export type MediaSearchStatus =
  | 'INDEXED_READY'
  | 'ASYNC_AUTO_TAG_PENDING'
  | 'DEGRADED_LEXICAL_ONLY'
  | 'ARCHIVED';

export interface MediaSemanticSearchPayload {
  contractVersion: 'internal.core.v1';
  ownerId: 'R12';
  r22BrandBucketId: string;
  assetKey: string;
  r38VisualTags: string[];
  queryText: string;
  hybridRelevanceScore: number;
  meets80msSla: boolean;
  assetDigestSha256: string;
  createdByActorId: string;
  cloudEventId: string;
}

export interface CreateMediaSemanticSearchInput {
  idempotencyKey: string;
  r22BrandBucketId: string;
  assetKey: string;
  r38VisualTags: string[];
  queryText: string;
}

export interface UpdateMediaSemanticSearchInput {
  expectedVersion: number;
  status: MediaSearchStatus;
  r38VisualTags?: string[];
}

@Injectable()
export class R12F72MediaSemanticSearchService {
  private readonly repo: PostisPrismaEntityRepository<MediaSemanticSearchPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch15PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<MediaSemanticSearchPayload>(
      'R12-F72',
      'com.meridian.r12.hybrid_media_semantic_search.v1',
      () => db.postisMediaSemanticSearchF72,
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

  public async indexAndSearchAsset(
    tenantId: string,
    actorId: string,
    input: CreateMediaSemanticSearchInput
  ): Promise<{
    record: ProdEntityRecord<MediaSemanticSearchPayload>;
    deduplicated: boolean;
  }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const started = performance.now();

    if (!input.assetKey.startsWith(`${input.r22BrandBucketId}/`)) {
      throw new ProdDomainError(
        403,
        'CROSS_BRAND_R2_FORBIDDEN',
        'Asset key must reside inside the R22 brand-isolated R2 bucket prefix'
      );
    }

    const degraded = this.isTenantDegraded(tenantId);
    const normalizedTags = input.r38VisualTags
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);

    const status: MediaSearchStatus =
      normalizedTags.length === 0
        ? 'ASYNC_AUTO_TAG_PENDING'
        : degraded
          ? 'DEGRADED_LEXICAL_ONLY'
          : 'INDEXED_READY';

    const queryTokens = input.queryText
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    const matched = queryTokens.filter((q) =>
      normalizedTags.some((t) => t.includes(q) || q.includes(t))
    ).length;
    const hybridRelevanceScore =
      queryTokens.length === 0
        ? 0
        : Number(
            Math.min(1, (matched / queryTokens.length) * 0.8 + 0.2).toFixed(2)
          );

    const assetDigestSha256 = createHash('sha256')
      .update(`${input.r22BrandBucketId}|${input.assetKey}|${normalizedTags.join(',')}`)
      .digest('hex');

    const cloudEvent = buildCloudEvent({
      type: 'com.meridian.r12.hybrid_media_semantic_search.v1',
      source: `/tenants/${tenantId}/media-search`,
      subject: input.idempotencyKey,
      tenantId,
      data: {
        r22BrandBucketId: input.r22BrandBucketId,
        assetKey: input.assetKey,
        status,
        hybridRelevanceScore,
      },
    });

    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    const payload: MediaSemanticSearchPayload = {
      contractVersion: 'internal.core.v1',
      ownerId: 'R12',
      r22BrandBucketId: input.r22BrandBucketId,
      assetKey: input.assetKey,
      r38VisualTags: normalizedTags,
      queryText: input.queryText,
      hybridRelevanceScore,
      meets80msSla: latencyMs < 80,
      assetDigestSha256,
      createdByActorId: actorId,
      cloudEventId: cloudEvent.id,
    };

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

  public listAssets(
    tenantId: string
  ): Promise<ProdEntityRecord<MediaSemanticSearchPayload>[]> {
    return this.repo.listByTenant(tenantId);
  }

  public getAsset(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<MediaSemanticSearchPayload>> {
    return this.repo.getById(tenantId, id);
  }

  public async updateAsset(
    tenantId: string,
    id: string,
    input: UpdateMediaSemanticSearchInput
  ): Promise<ProdEntityRecord<MediaSemanticSearchPayload>> {
    const started = performance.now();
    const existing = await this.repo.getById(tenantId, id);
    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: {
        ...existing.payload,
        r38VisualTags: input.r38VisualTags ?? existing.payload.r38VisualTags,
      },
      degradedFallback: existing.degradedFallback,
      latencyMs,
    });
  }

  public deleteAsset(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamAsset(tenantId: string, id: string): Promise<string> {
    const rec = await this.repo.getById(tenantId, id);
    return (
      formatSseEvent('media_search.indexed', {
        id: rec.id,
        status: rec.status,
        hybridRelevanceScore: rec.payload.hybridRelevanceScore,
        meets80msSla: rec.payload.meets80msSla,
      }) + formatSseEvent('done', { id: rec.id, checksum: rec.auditChecksum })
    );
  }
}
