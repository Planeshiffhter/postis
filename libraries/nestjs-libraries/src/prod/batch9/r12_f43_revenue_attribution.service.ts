import { createHash, createHmac } from 'node:crypto';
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
import { Batch9PrismaClientLike } from './r12_f41_agency_portal.service';

export interface RevenueAttributionPayload {
  contractVersion: 'internal.r29_r26_attribution.v1';
  ownerId: 'R12';
  crossRepoRefs: ['R29', 'R26', 'R07'];
  platform: 'linkedin' | 'x' | 'instagram' | 'youtube' | 'threads';
  destinationUrl: string;
  r29ShortSlug: string;
  cookielessAttributionToken: string;
  utmCampaign: string;
  firstCommentAutoPlacement: boolean;
  r26DealId: string | null;
  attributedRevenueUsd: number;
  createdByActorId: string;
}

export interface CreateRevenueAttributionInput {
  idempotencyKey: string;
  platform: 'linkedin' | 'x' | 'instagram' | 'youtube' | 'threads';
  destinationUrl: string;
  utmCampaign: string;
  r26DealId?: string;
  attributedRevenueUsd?: number;
}

export interface UpdateRevenueAttributionInput {
  expectedVersion: number;
  status: 'TRACKED' | 'CLOSED_WON' | 'ARCHIVED';
  r26DealId?: string;
  attributedRevenueUsd?: number;
}

const PENALIZED_LINK_PLATFORMS = new Set(['linkedin', 'x', 'instagram']);

@Injectable()
export class R12F43RevenueAttributionService {
  private readonly repo: PostisPrismaEntityRepository<RevenueAttributionPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch9PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<RevenueAttributionPayload>(
      'R12-F43',
      'com.meridian.r12.r29_closed_loop_link_revenue_attribution.v1',
      () => db.postisRevenueAttributionLinksF43,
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

  public async createAttributionLink(
    tenantId: string,
    actorId: string,
    input: CreateRevenueAttributionInput
  ): Promise<ProdEntityRecord<RevenueAttributionPayload>> {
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
        'REVENUE_ATTRIBUTION_DEGRADED_FAIL_CLOSED',
        'Closed-loop R29/R26 attribution sync is degraded'
      );
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(input.destinationUrl);
    } catch {
      throw new ProdDomainError(
        400,
        'INVALID_DESTINATION_URL',
        'Destination URL must be a valid HTTPS URL'
      );
    }
    if (parsedUrl.protocol !== 'https:') {
      throw new ProdDomainError(
        400,
        'HTTPS_REQUIRED',
        'Closed-loop attribution links require HTTPS destination URLs'
      );
    }

    const r29ShortSlug = createHash('sha256')
      .update(`${tenantId}|${input.destinationUrl}|${input.utmCampaign}`)
      .digest('hex')
      .slice(0, 12);

    const cookielessAttributionToken = createHmac(
      'sha256',
      getValidatedSigningSecret()
    )
      .update(`${tenantId}|${r29ShortSlug}|${input.platform}`)
      .digest('hex');

    const latencyMs = Math.max(1, Math.round(performance.now() - start));
    const payload: RevenueAttributionPayload = {
      contractVersion: 'internal.r29_r26_attribution.v1',
      ownerId: 'R12',
      crossRepoRefs: ['R29', 'R26', 'R07'],
      platform: input.platform,
      destinationUrl: parsedUrl.toString(),
      r29ShortSlug,
      cookielessAttributionToken,
      utmCampaign: input.utmCampaign,
      firstCommentAutoPlacement: PENALIZED_LINK_PLATFORMS.has(input.platform),
      r26DealId: input.r26DealId ?? null,
      attributedRevenueUsd: input.attributedRevenueUsd ?? 0,
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: input.r26DealId ? 'CLOSED_WON' : 'TRACKED',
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

  public async listLinks(
    tenantId: string
  ): Promise<ProdEntityRecord<RevenueAttributionPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getLink(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<RevenueAttributionPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'ATTRIBUTION_LINK_NOT_FOUND',
        `Revenue attribution link "${id}" not found`
      );
    }
    if (
      rec.version === 1 &&
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F43',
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

  public async updateLink(
    tenantId: string,
    id: string,
    input: UpdateRevenueAttributionInput
  ): Promise<ProdEntityRecord<RevenueAttributionPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.getLink(tenantId, id);
    const nextDealId = input.r26DealId ?? existing.payload.r26DealId;
    if (input.status === 'CLOSED_WON' && !nextDealId) {
      throw new ProdDomainError(
        409,
        'MISSING_R26_DEAL_ID',
        'CLOSED_WON attribution requires a linked R26 CRM deal ID'
      );
    }

    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: {
        ...existing.payload,
        r26DealId: nextDealId,
        attributedRevenueUsd:
          input.attributedRevenueUsd ?? existing.payload.attributedRevenueUsd,
      },
      degradedFallback: false,
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
    });
  }

  public async deleteLink(
    tenantId: string,
    id: string
  ): Promise<{ deleted: true; id: string }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    await this.repo.deleteEntity(tenantId, id);
    return { deleted: true, id };
  }

  public async streamLink(tenantId: string, id: string): Promise<string> {
    const rec = await this.getLink(tenantId, id);
    return formatSseEvent('revenue.attribution.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      status: rec.status,
      r29ShortSlug: rec.payload.r29ShortSlug,
      r26DealId: rec.payload.r26DealId,
      attributedRevenueUsd: rec.payload.attributedRevenueUsd,
      firstCommentAutoPlacement: rec.payload.firstCommentAutoPlacement,
      version: rec.version,
    });
  }
}
