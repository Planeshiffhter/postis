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
import { Batch13PrismaClientLike } from './r12_f61_crisis_kill_switch.service';

export interface NewsletterDigestPayload {
  contractVersion: 'internal.newsletter_repurposer.v1';
  ownerId: 'R12';
  crossRepoRefs: ['R25', 'R03', 'R38'];
  digestTitle: string;
  selectedThreadIds: string[];
  canSpamGdprOptInVerified: true;
  toneClashDetected: boolean;
  customNewsletterPromptApplied: boolean;
  createdByActorId: string;
}

export interface CreateNewsletterDigestInput {
  idempotencyKey: string;
  digestTitle: string;
  selectedThreadIds: string[];
  canSpamGdprOptInVerified: boolean;
  toneClashDetected: boolean;
  customNewsletterPrompt?: string;
}

export interface UpdateNewsletterDigestInput {
  expectedVersion: number;
  status: 'DIGEST_READY' | 'TONE_REVIEW_REQUIRED' | 'DISPATCHED_R25';
}

@Injectable()
export class R12F64NewsletterRepurposerService {
  private readonly repo: PostisPrismaEntityRepository<NewsletterDigestPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch13PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<NewsletterDigestPayload>(
      'R12-F64',
      'com.meridian.r12.social_to_email_newsletter_repurposer.v1',
      () => db.postisNewsletterDigestsF64,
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

  public async createDigest(
    tenantId: string,
    actorId: string,
    input: CreateNewsletterDigestInput
  ): Promise<ProdEntityRecord<NewsletterDigestPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    if (this.circuitBreaker.isOpen(tenantId)) {
      throw new ProdDomainError(
        503,
        'CIRCUIT_BREAKER_OPEN',
        'Circuit breaker is open for tenant'
      );
    }

    if (!input.canSpamGdprOptInVerified) {
      throw new ProdDomainError(
        400,
        'OPT_IN_CONSENT_REQUIRED',
        'CAN-SPAM / GDPR opt-in verification is mandatory before repurposing to email'
      );
    }
    if (input.selectedThreadIds.length > 5) {
      throw new ProdDomainError(
        400,
        'TOP_FIVE_LIMIT_EXCEEDED',
        `Weekly digest supports at most 5 threads; received ${input.selectedThreadIds.length}`
      );
    }

    const customApplied = Boolean(
      input.customNewsletterPrompt &&
        input.customNewsletterPrompt.trim().length > 0
    );
    const needsToneReview =
      (input.toneClashDetected && !customApplied) ||
      this.degradedTenants.has(tenantId);
    const latencyMs = Math.max(1, Math.round(performance.now() - start));

    const payload: NewsletterDigestPayload = {
      contractVersion: 'internal.newsletter_repurposer.v1',
      ownerId: 'R12',
      crossRepoRefs: ['R25', 'R03', 'R38'],
      digestTitle: input.digestTitle,
      selectedThreadIds: input.selectedThreadIds,
      canSpamGdprOptInVerified: true,
      toneClashDetected: input.toneClashDetected,
      customNewsletterPromptApplied: customApplied,
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: needsToneReview ? 'TONE_REVIEW_REQUIRED' : 'DIGEST_READY',
        payload,
        degradedFallback: needsToneReview,
        latencyMs,
      });
      return res.record;
    } catch (err) {
      this.circuitBreaker.recordFailure(tenantId);
      throw err;
    }
  }

  public async listDigests(
    tenantId: string
  ): Promise<ProdEntityRecord<NewsletterDigestPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getDigest(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<NewsletterDigestPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'NEWSLETTER_DIGEST_NOT_FOUND',
        `Newsletter digest "${id}" not found`
      );
    }
    if (
      rec.version === 1 &&
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F64',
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

  public async updateDigest(
    tenantId: string,
    id: string,
    input: UpdateNewsletterDigestInput
  ): Promise<ProdEntityRecord<NewsletterDigestPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.getDigest(tenantId, id);
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: existing.payload,
      degradedFallback: input.status === 'TONE_REVIEW_REQUIRED',
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
    });
  }

  public async deleteDigest(
    tenantId: string,
    id: string
  ): Promise<{ deleted: true; id: string }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    await this.repo.deleteEntity(tenantId, id);
    return { deleted: true, id };
  }

  public async streamDigest(tenantId: string, id: string): Promise<string> {
    const rec = await this.getDigest(tenantId, id);
    return formatSseEvent('newsletter.repurpose.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      status: rec.status,
      threadCount: rec.payload.selectedThreadIds.length,
      version: rec.version,
    });
  }
}
