import { createHmac, timingSafeEqual } from 'node:crypto';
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

export interface Batch6PrismaClientLike {
  postisCommsDeliveryLogF26: PrismaModelDelegate;
  postisEnterpriseScimSyncF27: PrismaModelDelegate;
  postisGraphSyncEntitiesF28: PrismaModelDelegate;
  postisAudioMediaSessionsF29: PrismaModelDelegate;
  postisOcrExtractionJobsF30: PrismaModelDelegate;
  postisTenantQuotaLedger: PrismaQuotaLedgerDelegate;
}

export interface EmailEdgeDeliveryPayload {
  contractVersion: 'contracts.download.rpc.v1';
  ownerId: 'OWN-18';
  senderDomain: string;
  recipientEmail: string;
  direction: 'OUTBOUND' | 'INBOUND_REPLY';
  mtaStsMode: 'enforce' | 'testing';
  dkimSignatureHex: string;
  dkimVerified: boolean;
  enqueueLatencyMs: number;
  withinEnqueueSla: boolean;
  createdByActorId: string;
}

export interface CreateEmailEdgeDeliveryInput {
  idempotencyKey: string;
  senderDomain: string;
  recipientEmail: string;
  direction: 'OUTBOUND' | 'INBOUND_REPLY';
  mtaStsMode: 'enforce' | 'testing';
  subject: string;
  dkimSignatureHex?: string;
}

export interface UpdateEmailEdgeDeliveryInput {
  expectedVersion: number;
  status: 'ENQUEUED' | 'QUEUED_DEGRADED' | 'DELIVERED' | 'BOUNCED';
}

const BLOCKED_DOMAINS = new Set(['invalid.local', 'blocked.example']);

export function signDkimEnvelope(
  tenantId: string,
  senderDomain: string,
  recipientEmail: string,
  subject: string
): string {
  const secret = getValidatedSigningSecret();
  return createHmac('sha256', secret)
    .update(
      `${tenantId}|${senderDomain.toLowerCase()}|${recipientEmail.toLowerCase()}|${subject}`
    )
    .digest('hex');
}

export function verifyDkimEnvelope(
  tenantId: string,
  senderDomain: string,
  recipientEmail: string,
  subject: string,
  providedHex: string
): boolean {
  const expected = signDkimEnvelope(
    tenantId,
    senderDomain,
    recipientEmail,
    subject
  );
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(providedHex, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

@Injectable()
export class R12F26EmailEdgeService {
  private readonly repo: PostisPrismaEntityRepository<EmailEdgeDeliveryPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch6PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<EmailEdgeDeliveryPayload>(
      'R12-F26',
      'com.meridian.r12.r25_branded_email_edge_inbound_reply_pipe.v1',
      () => db.postisCommsDeliveryLogF26,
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

  public async createDelivery(
    tenantId: string,
    actorId: string,
    input: CreateEmailEdgeDeliveryInput
  ): Promise<ProdEntityRecord<EmailEdgeDeliveryPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    if (this.circuitBreaker.isOpen(tenantId)) {
      throw new ProdDomainError(
        503,
        'CIRCUIT_BREAKER_OPEN',
        'Circuit breaker is open for tenant'
      );
    }

    const normalizedDomain = input.senderDomain.trim().toLowerCase();
    if (
      BLOCKED_DOMAINS.has(normalizedDomain) ||
      !normalizedDomain.includes('.')
    ) {
      throw new ProdDomainError(
        400,
        'EMAIL_DOMAIN_REJECTED',
        `Sender domain ${input.senderDomain} is not eligible for DKIM/MTA-STS dispatch`
      );
    }

    const expectedSig = signDkimEnvelope(
      tenantId,
      normalizedDomain,
      input.recipientEmail,
      input.subject
    );

    if (input.dkimSignatureHex) {
      const ok = verifyDkimEnvelope(
        tenantId,
        normalizedDomain,
        input.recipientEmail,
        input.subject,
        input.dkimSignatureHex
      );
      if (!ok) {
        throw new ProdDomainError(
          400,
          'DKIM_SIGNATURE_INVALID',
          'Provided DKIM HMAC-SHA256 signature failed verification'
        );
      }
    }

    const degraded = this.degradedTenants.has(tenantId);
    const enqueueLatencyMs = Math.max(1, Math.round(performance.now() - start));

    const payload: EmailEdgeDeliveryPayload = {
      contractVersion: 'contracts.download.rpc.v1',
      ownerId: 'OWN-18',
      senderDomain: normalizedDomain,
      recipientEmail: input.recipientEmail.trim().toLowerCase(),
      direction: input.direction,
      mtaStsMode: input.mtaStsMode,
      dkimSignatureHex: expectedSig,
      dkimVerified: true,
      enqueueLatencyMs,
      withinEnqueueSla: enqueueLatencyMs < 120,
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: degraded ? 'QUEUED_DEGRADED' : 'ENQUEUED',
        payload,
        degradedFallback: degraded,
        latencyMs: enqueueLatencyMs,
      });
      return res.record;
    } catch (err) {
      this.circuitBreaker.recordFailure(tenantId);
      throw err;
    }
  }

  public async listDeliveries(
    tenantId: string
  ): Promise<ProdEntityRecord<EmailEdgeDeliveryPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getDelivery(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<EmailEdgeDeliveryPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'EMAIL_DELIVERY_NOT_FOUND',
        `Record "${id}" not found`
      );
    }
    if (
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F26',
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

  public async updateDelivery(
    tenantId: string,
    id: string,
    input: UpdateEmailEdgeDeliveryInput
  ): Promise<ProdEntityRecord<EmailEdgeDeliveryPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.repo.getById(tenantId, id);
    if (!existing) {
      throw new ProdDomainError(
        404,
        'EMAIL_DELIVERY_NOT_FOUND',
        `Record "${id}" not found`
      );
    }
    if (existing.status === 'DELIVERED' && input.status === 'ENQUEUED') {
      throw new ProdDomainError(
        409,
        'INVALID_DELIVERY_TRANSITION',
        'Cannot re-enqueue an already delivered email envelope'
      );
    }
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

  public async deleteDelivery(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamProgress(tenantId: string, id: string): Promise<string> {
    const rec = await this.getDelivery(tenantId, id);
    return formatSseEvent('email.edge.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      senderDomain: rec.payload.senderDomain,
      direction: rec.payload.direction,
      status: rec.status,
      version: rec.version,
      cloudEventType:
        'com.meridian.r12.r25_branded_email_edge_inbound_reply_pipe.v1',
      checksum: rec.auditChecksum,
    });
  }
}
