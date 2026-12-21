import { createHash, createHmac } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { performance } from 'perf_hooks';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { getValidatedSigningSecret } from '@gitroom/nestjs-libraries/security/postis-env';
import {
  formatSseEvent,
  PostisPrismaEntityRepository,
  PrismaModelDelegate,
  PrismaQuotaLedgerDelegate,
  ProdDomainError,
  ProdEntityRecord,
  TenantCircuitBreaker,
  TenantRateLimiter,
  verifyAuditHmac,
} from '../batch1/batch1.repository';

export interface Batch10PrismaClientLike {
  postisSupportTicketEscalationsF46: PrismaModelDelegate;
  postisRateLimitOrchestrationsF47: PrismaModelDelegate;
  postisExecGhostwritingQueuesF48: PrismaModelDelegate;
  postisThreadCarouselCompilationsF49: PrismaModelDelegate;
  postisFirstCommentAutoLinksF50: PrismaModelDelegate;
  postisTenantQuotaLedger: PrismaQuotaLedgerDelegate;
}

export interface SupportTicketEscalationPayload {
  contractVersion: 'internal.r21_support_escalation.v1';
  ownerId: 'R12';
  crossRepoRefs: ['R21', 'R26', 'R22', 'R38'];
  socialThreadId: string;
  senderHandle: string;
  triageCategory: 'billing' | 'bug' | 'outage' | 'general';
  r21ContactMergeId: string;
  r21TicketRef: string;
  r22PiiScopeApproved: boolean;
  webhookSignatureHex: string;
  dmToTicketLatencyMs: number;
  withinFiveSecSla: boolean;
  createdByActorId: string;
}

export interface CreateSupportEscalationInput {
  idempotencyKey: string;
  socialThreadId: string;
  senderHandle: string;
  triageCategory: 'billing' | 'bug' | 'outage' | 'general';
  containsPii: boolean;
  r22PiiScopeApproved: boolean;
  messagePreview: string;
}

export interface UpdateSupportEscalationInput {
  expectedVersion: number;
  status: 'ESCALATED' | 'LINKED_R21' | 'RESOLVED';
  r21TicketRef?: string;
}

@Injectable()
export class R12F46SupportEscalationService {
  private readonly repo: PostisPrismaEntityRepository<SupportTicketEscalationPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch10PrismaClientLike;
    this.repo =
      new PostisPrismaEntityRepository<SupportTicketEscalationPayload>(
        'R12-F46',
        'com.meridian.r12.r21_deep_support_ticket_escalation.v1',
        () => db.postisSupportTicketEscalationsF46,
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

  public async createEscalation(
    tenantId: string,
    actorId: string,
    input: CreateSupportEscalationInput
  ): Promise<ProdEntityRecord<SupportTicketEscalationPayload>> {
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
        'R21_ESCALATION_DEGRADED_FAIL_CLOSED',
        'R21 support escalation webhook pipeline is degraded'
      );
    }

    if (input.containsPii && !input.r22PiiScopeApproved) {
      throw new ProdDomainError(
        400,
        'R22_PII_SCOPE_TRANSFER_DENIED',
        'Cannot transfer PII to R21 without R22 PII scope approval'
      );
    }

    const r21ContactMergeId = createHash('sha256')
      .update(`${tenantId}|${input.senderHandle.trim().toLowerCase()}`)
      .digest('hex')
      .slice(0, 24);

    const r21TicketRef = `R21-${r21ContactMergeId.slice(0, 8).toUpperCase()}`;
    const webhookSignatureHex = createHmac(
      'sha256',
      getValidatedSigningSecret()
    )
      .update(`${tenantId}|${input.socialThreadId}|${r21ContactMergeId}`)
      .digest('hex');

    const dmToTicketLatencyMs = Math.max(
      1,
      Math.round(performance.now() - start)
    );
    const payload: SupportTicketEscalationPayload = {
      contractVersion: 'internal.r21_support_escalation.v1',
      ownerId: 'R12',
      crossRepoRefs: ['R21', 'R26', 'R22', 'R38'],
      socialThreadId: input.socialThreadId,
      senderHandle: input.senderHandle,
      triageCategory: input.triageCategory,
      r21ContactMergeId,
      r21TicketRef,
      r22PiiScopeApproved: input.r22PiiScopeApproved,
      webhookSignatureHex,
      dmToTicketLatencyMs,
      withinFiveSecSla: dmToTicketLatencyMs < 5000,
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: 'ESCALATED',
        payload,
        degradedFallback: false,
        latencyMs: dmToTicketLatencyMs,
      });
      return res.record;
    } catch (err) {
      this.circuitBreaker.recordFailure(tenantId);
      throw err;
    }
  }

  public async listEscalations(
    tenantId: string
  ): Promise<ProdEntityRecord<SupportTicketEscalationPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getEscalation(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<SupportTicketEscalationPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'ESCALATION_NOT_FOUND',
        `Support escalation "${id}" not found`
      );
    }
    if (
      rec.version === 1 &&
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F46',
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

  public async updateEscalation(
    tenantId: string,
    id: string,
    input: UpdateSupportEscalationInput
  ): Promise<ProdEntityRecord<SupportTicketEscalationPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.getEscalation(tenantId, id);
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: {
        ...existing.payload,
        r21TicketRef: input.r21TicketRef ?? existing.payload.r21TicketRef,
      },
      degradedFallback: false,
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
    });
  }

  public async deleteEscalation(
    tenantId: string,
    id: string
  ): Promise<{ deleted: true; id: string }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    await this.repo.deleteEntity(tenantId, id);
    return { deleted: true, id };
  }

  public async streamEscalation(tenantId: string, id: string): Promise<string> {
    const rec = await this.getEscalation(tenantId, id);
    return formatSseEvent('support.escalation.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      status: rec.status,
      r21TicketRef: rec.payload.r21TicketRef,
      r21ContactMergeId: rec.payload.r21ContactMergeId,
      withinFiveSecSla: rec.payload.withinFiveSecSla,
      version: rec.version,
    });
  }
}
