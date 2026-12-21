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
import { Batch10PrismaClientLike } from './r12_f46_support_escalation.service';

export interface FirstCommentAutoLinkPayload {
  contractVersion: 'internal.first_comment_linker.v1';
  ownerId: 'R12';
  crossRepoRefs: ['R29'];
  platform: 'linkedin' | 'instagram' | 'x' | 'threads';
  parentPostId: string;
  targetUrl: string;
  r29ShortSlug: string;
  r29HookSignatureHex: string;
  placementMode: 'FIRST_COMMENT' | 'BIO_LINK_FALLBACK';
  projectedReachUpliftPct: number;
  createdByActorId: string;
}

export interface CreateFirstCommentLinkInput {
  idempotencyKey: string;
  platform: 'linkedin' | 'instagram' | 'x' | 'threads';
  parentPostId: string;
  targetUrl: string;
  commentBlocked?: boolean;
}

export interface UpdateFirstCommentLinkInput {
  expectedVersion: number;
  status: 'ARMED' | 'COMMENT_POSTED' | 'BIO_LINK_FALLBACK';
  commentBlocked?: boolean;
}

@Injectable()
export class R12F50FirstCommentAutoLinkerService {
  private readonly repo: PostisPrismaEntityRepository<FirstCommentAutoLinkPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch10PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<FirstCommentAutoLinkPayload>(
      'R12-F50',
      'com.meridian.r12.platform_safe_first_comment_auto_linker.v1',
      () => db.postisFirstCommentAutoLinksF50,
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

  public async createAutoLink(
    tenantId: string,
    actorId: string,
    input: CreateFirstCommentLinkInput
  ): Promise<ProdEntityRecord<FirstCommentAutoLinkPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    if (this.circuitBreaker.isOpen(tenantId)) {
      throw new ProdDomainError(
        503,
        'CIRCUIT_BREAKER_OPEN',
        'Circuit breaker is open for tenant'
      );
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(input.targetUrl);
    } catch {
      throw new ProdDomainError(
        400,
        'INVALID_TARGET_URL',
        'Target URL must be a valid HTTPS URL'
      );
    }
    if (parsedUrl.protocol !== 'https:') {
      throw new ProdDomainError(
        400,
        'HTTPS_TARGET_REQUIRED',
        'First-comment auto-linker requires HTTPS destination URLs'
      );
    }

    const r29ShortSlug = createHash('sha256')
      .update(`${tenantId}|${input.parentPostId}|${parsedUrl.toString()}`)
      .digest('hex')
      .slice(0, 12);

    const r29HookSignatureHex = createHmac(
      'sha256',
      getValidatedSigningSecret()
    )
      .update(`${tenantId}|${input.parentPostId}|${r29ShortSlug}`)
      .digest('hex');

    const useBioFallback =
      Boolean(input.commentBlocked) || this.degradedTenants.has(tenantId);
    const latencyMs = Math.max(1, Math.round(performance.now() - start));

    const payload: FirstCommentAutoLinkPayload = {
      contractVersion: 'internal.first_comment_linker.v1',
      ownerId: 'R12',
      crossRepoRefs: ['R29'],
      platform: input.platform,
      parentPostId: input.parentPostId,
      targetUrl: parsedUrl.toString(),
      r29ShortSlug,
      r29HookSignatureHex,
      placementMode: useBioFallback ? 'BIO_LINK_FALLBACK' : 'FIRST_COMMENT',
      projectedReachUpliftPct: useBioFallback ? 15 : 30,
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: useBioFallback ? 'BIO_LINK_FALLBACK' : 'ARMED',
        payload,
        degradedFallback: useBioFallback,
        latencyMs,
      });
      return res.record;
    } catch (err) {
      this.circuitBreaker.recordFailure(tenantId);
      throw err;
    }
  }

  public async listAutoLinks(
    tenantId: string
  ): Promise<ProdEntityRecord<FirstCommentAutoLinkPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getAutoLink(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<FirstCommentAutoLinkPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'AUTO_LINK_NOT_FOUND',
        `First-comment auto-link "${id}" not found`
      );
    }
    if (
      rec.version === 1 &&
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F50',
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

  public async updateAutoLink(
    tenantId: string,
    id: string,
    input: UpdateFirstCommentLinkInput
  ): Promise<ProdEntityRecord<FirstCommentAutoLinkPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.getAutoLink(tenantId, id);
    const useBioFallback =
      input.commentBlocked === true || input.status === 'BIO_LINK_FALLBACK';
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: {
        ...existing.payload,
        placementMode: useBioFallback ? 'BIO_LINK_FALLBACK' : 'FIRST_COMMENT',
      },
      degradedFallback: useBioFallback,
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
    });
  }

  public async deleteAutoLink(
    tenantId: string,
    id: string
  ): Promise<{ deleted: true; id: string }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    await this.repo.deleteEntity(tenantId, id);
    return { deleted: true, id };
  }

  public async streamAutoLink(tenantId: string, id: string): Promise<string> {
    const rec = await this.getAutoLink(tenantId, id);
    return formatSseEvent('firstcomment.linker.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      status: rec.status,
      placementMode: rec.payload.placementMode,
      r29ShortSlug: rec.payload.r29ShortSlug,
      projectedReachUpliftPct: rec.payload.projectedReachUpliftPct,
      version: rec.version,
    });
  }
}
