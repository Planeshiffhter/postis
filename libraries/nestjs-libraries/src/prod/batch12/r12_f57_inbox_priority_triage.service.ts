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

export interface InboxPriorityTriagePayload {
  contractVersion: 'internal.inbox_priority_triage.v1';
  ownerId: 'R12';
  crossRepoRefs: ['R26', 'R21', 'R38'];
  commentId: string;
  r38Intent: 'BUYER' | 'VIP_SUPPORT' | 'GENERAL' | 'SPAM';
  r26VipTag: boolean;
  priorityRank: 'P0_VIP' | 'P1_BUYER' | 'P2_GENERAL' | 'HIDDEN_SPAM';
  autoHidden: boolean;
  responseSlaSeconds: number;
  withinTwoMinVipSla: boolean;
  createdByActorId: string;
}

export interface CreateInboxTriageInput {
  idempotencyKey: string;
  commentId: string;
  r38Intent: 'BUYER' | 'VIP_SUPPORT' | 'GENERAL' | 'SPAM';
  r26VipTag: boolean;
  containsSlurOrSpam: boolean;
  responseSlaSeconds?: number;
}

export interface UpdateInboxTriageInput {
  expectedVersion: number;
  status: 'PRIORITIZED' | 'AUTO_HIDDEN' | 'RESPONDED';
}

@Injectable()
export class R12F57InboxPriorityTriageService {
  private readonly repo: PostisPrismaEntityRepository<InboxPriorityTriagePayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch12PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<InboxPriorityTriagePayload>(
      'R12-F57',
      'com.meridian.r12.unified_social_inbox_priority_triage.v1',
      () => db.postisInboxPriorityTriageF57,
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

  public async triageItem(
    tenantId: string,
    actorId: string,
    input: CreateInboxTriageInput
  ): Promise<ProdEntityRecord<InboxPriorityTriagePayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    if (this.circuitBreaker.isOpen(tenantId)) {
      throw new ProdDomainError(
        503,
        'CIRCUIT_BREAKER_OPEN',
        'Circuit breaker is open for tenant'
      );
    }

    const autoHidden = input.containsSlurOrSpam || input.r38Intent === 'SPAM';
    const priorityRank = autoHidden
      ? 'HIDDEN_SPAM'
      : input.r26VipTag
      ? 'P0_VIP'
      : input.r38Intent === 'BUYER'
      ? 'P1_BUYER'
      : 'P2_GENERAL';

    const responseSlaSeconds = input.responseSlaSeconds ?? 75;
    const isDegradedPoll = this.degradedTenants.has(tenantId);
    const latencyMs = Math.max(1, Math.round(performance.now() - start));

    const payload: InboxPriorityTriagePayload = {
      contractVersion: 'internal.inbox_priority_triage.v1',
      ownerId: 'R12',
      crossRepoRefs: ['R26', 'R21', 'R38'],
      commentId: input.commentId,
      r38Intent: input.r38Intent,
      r26VipTag: input.r26VipTag,
      priorityRank,
      autoHidden,
      responseSlaSeconds,
      withinTwoMinVipSla: responseSlaSeconds < 120,
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: autoHidden ? 'AUTO_HIDDEN' : 'PRIORITIZED',
        payload,
        degradedFallback: isDegradedPoll,
        latencyMs,
      });
      return res.record;
    } catch (err) {
      this.circuitBreaker.recordFailure(tenantId);
      throw err;
    }
  }

  public async listItems(
    tenantId: string
  ): Promise<ProdEntityRecord<InboxPriorityTriagePayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getItem(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<InboxPriorityTriagePayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'TRIAGE_ITEM_NOT_FOUND',
        `Inbox triage item "${id}" not found`
      );
    }
    if (
      rec.version === 1 &&
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F57',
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

  public async updateItem(
    tenantId: string,
    id: string,
    input: UpdateInboxTriageInput
  ): Promise<ProdEntityRecord<InboxPriorityTriagePayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.getItem(tenantId, id);
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: existing.payload,
      degradedFallback: existing.degradedFallback,
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
    });
  }

  public async deleteItem(
    tenantId: string,
    id: string
  ): Promise<{ deleted: true; id: string }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    await this.repo.deleteEntity(tenantId, id);
    return { deleted: true, id };
  }

  public async streamItem(tenantId: string, id: string): Promise<string> {
    const rec = await this.getItem(tenantId, id);
    return formatSseEvent('inbox.triage.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      status: rec.status,
      priorityRank: rec.payload.priorityRank,
      autoHidden: rec.payload.autoHidden,
      version: rec.version,
    });
  }
}
