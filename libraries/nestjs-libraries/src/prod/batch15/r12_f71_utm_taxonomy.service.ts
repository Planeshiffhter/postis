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

export interface Batch15PrismaClientLike {
  postisUtmTaxonomyF71: PrismaModelDelegate;
  postisMediaSemanticSearchF72: PrismaModelDelegate;
  postisLaunchWarRoomF73: PrismaModelDelegate;
  postisSovereignPodsF74: PrismaModelDelegate;
  postisDmLeadFunnelsF75: PrismaModelDelegate;
  postisTenantQuotaLedger: PrismaQuotaLedgerDelegate;
}

export type UtmTaxonomyStatus =
  | 'GOVERNED_CLEAN'
  | 'AUTO_NORMALIZED'
  | 'BLOCKED_MALFORMED'
  | 'ARCHIVED';

export interface UtmTaxonomyPayload {
  contractVersion: 'internal.core.v1';
  ownerId: 'R12';
  baseUrl: string;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  autoNormalized: boolean;
  canonicalTaggedUrl: string;
  canonicalUrlSha256: string;
  createdByActorId: string;
  cloudEventId: string;
}

export interface CreateUtmTaxonomyInput {
  idempotencyKey: string;
  baseUrl: string;
  utmSource: 'linkedin' | 'x' | 'instagram' | 'youtube' | 'newsletter';
  utmMedium: 'organic_social' | 'paid_social' | 'email' | 'partner';
  utmCampaign: string;
  autoNormalizeLegacy?: boolean;
}

export interface UpdateUtmTaxonomyInput {
  expectedVersion: number;
  status: UtmTaxonomyStatus;
}

const UTM_CAMPAIGN_REGEX = /^[a-z0-9][a-z0-9_-]{1,63}$/;

@Injectable()
export class R12F71UtmTaxonomyService {
  private readonly repo: PostisPrismaEntityRepository<UtmTaxonomyPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch15PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<UtmTaxonomyPayload>(
      'R12-F71',
      'com.meridian.r12.utm_taxonomy_governance.v1',
      () => db.postisUtmTaxonomyF71,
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

  public async enforceUtmLink(
    tenantId: string,
    actorId: string,
    input: CreateUtmTaxonomyInput
  ): Promise<{
    record: ProdEntityRecord<UtmTaxonomyPayload>;
    deduplicated: boolean;
  }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const started = performance.now();

    let campaign = input.utmCampaign.trim();
    let autoNormalized = false;

    if (!UTM_CAMPAIGN_REGEX.test(campaign)) {
      if (input.autoNormalizeLegacy) {
        campaign = campaign
          .toLowerCase()
          .replace(/[^a-z0-9_-]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 64);
        autoNormalized = true;
      }
      if (!UTM_CAMPAIGN_REGEX.test(campaign)) {
        throw new ProdDomainError(
          400,
          'MALFORMED_UTM_POLICY_VIOLATION',
          'utmCampaign violates strict lowercase [a-z0-9_-] taxonomy policy'
        );
      }
    }

    const url = new URL(input.baseUrl);
    url.searchParams.set('utm_source', input.utmSource);
    url.searchParams.set('utm_medium', input.utmMedium);
    url.searchParams.set('utm_campaign', campaign);
    const canonicalTaggedUrl = url.toString();
    const canonicalUrlSha256 = createHash('sha256')
      .update(canonicalTaggedUrl)
      .digest('hex');

    const degraded = this.isTenantDegraded(tenantId);
    const status: UtmTaxonomyStatus = autoNormalized
      ? 'AUTO_NORMALIZED'
      : 'GOVERNED_CLEAN';

    const cloudEvent = buildCloudEvent({
      type: 'com.meridian.r12.utm_taxonomy_governance.v1',
      source: `/tenants/${tenantId}/utm-enforcer`,
      subject: input.idempotencyKey,
      tenantId,
      data: {
        utmSource: input.utmSource,
        utmMedium: input.utmMedium,
        utmCampaign: campaign,
        autoNormalized,
      },
    });

    const payload: UtmTaxonomyPayload = {
      contractVersion: 'internal.core.v1',
      ownerId: 'R12',
      baseUrl: input.baseUrl,
      utmSource: input.utmSource,
      utmMedium: input.utmMedium,
      utmCampaign: campaign,
      autoNormalized,
      canonicalTaggedUrl,
      canonicalUrlSha256,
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

  public listLinks(
    tenantId: string
  ): Promise<ProdEntityRecord<UtmTaxonomyPayload>[]> {
    return this.repo.listByTenant(tenantId);
  }

  public getLink(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<UtmTaxonomyPayload>> {
    return this.repo.getById(tenantId, id);
  }

  public async updateLink(
    tenantId: string,
    id: string,
    input: UpdateUtmTaxonomyInput
  ): Promise<ProdEntityRecord<UtmTaxonomyPayload>> {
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

  public deleteLink(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamLink(tenantId: string, id: string): Promise<string> {
    const rec = await this.repo.getById(tenantId, id);
    return (
      formatSseEvent('utm.governed', {
        id: rec.id,
        status: rec.status,
        canonicalTaggedUrl: rec.payload.canonicalTaggedUrl,
      }) + formatSseEvent('done', { id: rec.id, checksum: rec.auditChecksum })
    );
  }
}
