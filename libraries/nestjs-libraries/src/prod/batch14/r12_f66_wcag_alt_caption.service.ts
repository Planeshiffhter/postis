import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { performance } from 'node:perf_hooks';
import { PrismaService } from '../../database/prisma/prisma.service';
import {
  buildCloudEvent,
  formatSseEvent,
  TenantCircuitBreaker,
  TenantRateLimiter,
  PostisPrismaEntityRepository,
  PrismaModelDelegate,
  PrismaQuotaLedgerDelegate,
  ProdDomainError,
  ProdEntityRecord,
} from '../batch1/batch1.repository';

export interface Batch14PrismaClientLike {
  postisWcagAltCaptionF66: PrismaModelDelegate;
  postisDealSignalListeningF67: PrismaModelDelegate;
  postisAgencyBrandBillingF68: PrismaModelDelegate;
  postisOAuthTokenHealthF69: PrismaModelDelegate;
  postisEnterpriseMcpGuardF70: PrismaModelDelegate;
  postisTenantQuotaLedger: PrismaQuotaLedgerDelegate;
}

export type WcagMediaType = 'IMAGE' | 'VIDEO' | 'CAROUSEL';
export type WcagStatus =
  | 'COMPLIANT'
  | 'NEEDS_HUMAN_ALT_REVIEW'
  | 'BLOCKED'
  | 'EXEMPTED';

export interface WcagAltCaptionPayload {
  contractVersion: 'internal.core.v1';
  ownerId: 'R12';
  assetUrl: string;
  mediaType: WcagMediaType;
  altText: string;
  vttCaptionPresent: boolean;
  r10VttVerified: boolean;
  wcagLevel: 'WCAG_2_2_AA';
  altQualityScore: number;
  captionDigestSha256: string;
  createdByActorId: string;
  cloudEventId: string;
}

export interface CreateWcagAltCaptionInput {
  idempotencyKey: string;
  assetUrl: string;
  mediaType: WcagMediaType;
  altText: string;
  vttContent?: string;
  r10VttVerified?: boolean;
}

export interface UpdateWcagAltCaptionInput {
  expectedVersion: number;
  status: WcagStatus;
  altText?: string;
}

const GENERIC_ALT_PATTERNS = new Set([
  'image',
  'photo',
  'picture',
  'img',
  'untitled',
  'graphic',
  'video',
  'thumbnail',
  'screenshot',
]);

@Injectable()
export class R12F66WcagAltCaptionService {
  private readonly repo: PostisPrismaEntityRepository<WcagAltCaptionPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch14PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<WcagAltCaptionPayload>(
      'R12-F66',
      'com.meridian.r12.wcag_alt_text_caption_enforcer.v1',
      () => db.postisWcagAltCaptionF66,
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

  public async enforceAccessibility(
    tenantId: string,
    actorId: string,
    input: CreateWcagAltCaptionInput
  ): Promise<{
    record: ProdEntityRecord<WcagAltCaptionPayload>;
    deduplicated: boolean;
  }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const started = performance.now();

    const normalizedAlt = input.altText.trim();
    if (
      normalizedAlt.length < 12 ||
      GENERIC_ALT_PATTERNS.has(normalizedAlt.toLowerCase())
    ) {
      throw new ProdDomainError(
        400,
        'GENERIC_ALT_TEXT_REJECTED',
        'Alt-text must be context-aware and at least 12 characters (generic placeholders violate WCAG 2.2 AA)'
      );
    }

    const vttText = (input.vttContent ?? '').trim();
    const hasValidVttHeader = vttText.startsWith('WEBVTT');
    const r10Verified = Boolean(input.r10VttVerified || hasValidVttHeader);

    if (input.mediaType === 'VIDEO' && !r10Verified) {
      throw new ProdDomainError(
        400,
        'MISSING_VTT_CAPTIONS',
        'Video assets require valid WEBVTT captions or R10 caption verification for WCAG 2.2 AA compliance'
      );
    }

    const degraded = this.isTenantDegraded(tenantId);
    const status: WcagStatus = degraded
      ? 'NEEDS_HUMAN_ALT_REVIEW'
      : 'COMPLIANT';
    const wordCount = normalizedAlt.split(/\s+/).filter(Boolean).length;
    const altQualityScore = Math.min(100, 60 + Math.min(40, wordCount * 5));
    const captionDigestSha256 = createHash('sha256').update(
      `${input.assetUrl}|${normalizedAlt}|${vttText}`
    ).digest('hex');

    const cloudEvent = buildCloudEvent({ type: 'com.meridian.r12.wcag_alt_text_caption_enforcer.v1', source: `/tenants/${tenantId}/wcag-enforcer`, subject: input.idempotencyKey, tenantId, data: {
        assetUrl: input.assetUrl,
        mediaType: input.mediaType,
        status,
        altQualityScore,
      } });

    const payload: WcagAltCaptionPayload = {
      contractVersion: 'internal.core.v1',
      ownerId: 'R12',
      assetUrl: input.assetUrl,
      mediaType: input.mediaType,
      altText: normalizedAlt,
      vttCaptionPresent: hasValidVttHeader,
      r10VttVerified: r10Verified,
      wcagLevel: 'WCAG_2_2_AA',
      altQualityScore,
      captionDigestSha256,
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

  public listChecks(
    tenantId: string
  ): Promise<ProdEntityRecord<WcagAltCaptionPayload>[]> {
    return this.repo.listByTenant(tenantId);
  }

  public getCheck(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<WcagAltCaptionPayload>> {
    return this.repo.getById(tenantId, id);
  }

  public async updateCheck(
    tenantId: string,
    id: string,
    input: UpdateWcagAltCaptionInput
  ): Promise<ProdEntityRecord<WcagAltCaptionPayload>> {
    const started = performance.now();
    const existing = await this.repo.getById(tenantId, id);
    const updatedAlt = input.altText
      ? input.altText.trim()
      : existing.payload.altText;
    if (
      updatedAlt.length < 12 ||
      GENERIC_ALT_PATTERNS.has(updatedAlt.toLowerCase())
    ) {
      throw new ProdDomainError(
        400,
        'GENERIC_ALT_TEXT_REJECTED',
        'Updated alt-text must be context-aware and at least 12 characters'
      );
    }
    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: {
        ...existing.payload,
        altText: updatedAlt,
      },
      degradedFallback: existing.degradedFallback,
      latencyMs,
    });
  }

  public deleteCheck(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamCheck(tenantId: string, id: string): Promise<string> {
    const rec = await this.repo.getById(tenantId, id);
    return (
      formatSseEvent('wcag.audit', {
        id: rec.id,
        status: rec.status,
        wcagLevel: rec.payload.wcagLevel,
        altQualityScore: rec.payload.altQualityScore,
        r10VttVerified: rec.payload.r10VttVerified,
      }) + formatSseEvent('done', { id: rec.id, checksum: rec.auditChecksum })
    );
  }
}
