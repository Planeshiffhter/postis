import { Injectable } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';
import { performance } from 'perf_hooks';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { getValidatedAuditSecret } from '@gitroom/nestjs-libraries/security/postis-env';
import {
  formatSseEvent,
  PostisPrismaEntityRepository,
  ProdDomainError,
  ProdEntityRecord,
  TenantCircuitBreaker,
  TenantRateLimiter,
  verifyAuditHmac,
} from '../batch1/batch1.repository';
import { Batch4PrismaClientLike } from './r12_f16_sdk_grants.service';

export type BillingPlanTier = 'FREE' | 'PRO' | 'ENTERPRISE';

const PLAN_INCLUDED_UNITS: Record<BillingPlanTier, number> = {
  FREE: 1000,
  PRO: 25000,
  ENTERPRISE: 500000,
};

export interface BillingEntitlementPayload {
  contractVersion: 'contracts.telemetry.otel.v1';
  ownerId: 'OWN-14';
  stripeCustomerId: string;
  planTier: BillingPlanTier;
  billingWindow: string;
  includedUnits: number;
  consumedUnits: number;
  overageUnits: number;
  overageCostCents: number;
  stripeSignatureVerified: boolean;
  withinEntitlementSla: boolean;
  createdByActorId: string;
}

export interface CreateBillingEntitlementInput {
  idempotencyKey: string;
  stripeCustomerId: string;
  planTier: BillingPlanTier;
  billingWindow: string;
  consumedUnits: number;
  stripeWebhookPayload: string;
  stripeSignatureHex: string;
}

export interface UpdateBillingEntitlementInput {
  expectedVersion: number;
  status: 'ACTIVE' | 'PAST_DUE' | 'CANCELED';
  planTier?: BillingPlanTier;
  consumedUnits?: number;
}

export function signStripeMeteringPayload(rawPayload: string): string {
  return createHmac('sha256', getValidatedAuditSecret())
    .update(rawPayload)
    .digest('hex');
}

function verifyStripeMeteringSignature(
  rawPayload: string,
  providedHex: string
): boolean {
  const expected = signStripeMeteringPayload(rawPayload);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(providedHex, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

@Injectable()
export class R12F20BillingEntitlementsService {
  private readonly repo: PostisPrismaEntityRepository<BillingEntitlementPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch4PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<BillingEntitlementPayload>(
      'R12-F20',
      'com.meridian.r12.stripe_usage_metering_self_serve_billing.v1',
      () => db.postisBillingEntitlementsF20,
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

  public async recordEntitlement(
    tenantId: string,
    actorId: string,
    input: CreateBillingEntitlementInput
  ): Promise<ProdEntityRecord<BillingEntitlementPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const startedAt = performance.now();

    if (
      !verifyStripeMeteringSignature(
        input.stripeWebhookPayload,
        input.stripeSignatureHex
      )
    ) {
      throw new ProdDomainError(
        403,
        'STRIPE_SIGNATURE_INVALID',
        'Stripe metering webhook HMAC-SHA256 signature verification failed'
      );
    }

    const includedUnits = PLAN_INCLUDED_UNITS[input.planTier];
    const overageUnits = Math.max(0, input.consumedUnits - includedUnits);
    const overageCostCents = overageUnits * 2;
    const elapsedMs = Math.max(0, Math.round(performance.now() - startedAt));

    const payload: BillingEntitlementPayload = {
      contractVersion: 'contracts.telemetry.otel.v1',
      ownerId: 'OWN-14',
      stripeCustomerId: input.stripeCustomerId,
      planTier: input.planTier,
      billingWindow: input.billingWindow,
      includedUnits,
      consumedUnits: input.consumedUnits,
      overageUnits,
      overageCostCents,
      stripeSignatureVerified: true,
      withinEntitlementSla: elapsedMs < 10,
      createdByActorId: actorId,
    };

    const res = await this.repo.createIdempotent({
      tenantId,
      idempotencyKey: input.idempotencyKey,
      status: 'ACTIVE',
      payload,
      degradedFallback: this.isTenantDegraded(tenantId),
      latencyMs: elapsedMs,
      quotaCost: Math.max(
        1,
        Math.min(100, Math.ceil(input.consumedUnits / 10))
      ),
    });
    return res.record;
  }

  public async listEntitlements(
    tenantId: string
  ): Promise<ProdEntityRecord<BillingEntitlementPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getEntitlement(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<BillingEntitlementPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'BILLING_ENTITLEMENT_NOT_FOUND',
        `Billing entitlement "${id}" not found`
      );
    }
    return rec;
  }

  public async updateEntitlement(
    tenantId: string,
    id: string,
    input: UpdateBillingEntitlementInput
  ): Promise<ProdEntityRecord<BillingEntitlementPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const startedAt = performance.now();

    if (this.isTenantDegraded(tenantId) && input.status === 'CANCELED') {
      throw new ProdDomainError(
        503,
        'BILLING_DEGRADED_FAIL_CLOSED',
        'Subscription cancellations fail closed while billing sync is degraded'
      );
    }

    const existing = await this.getEntitlement(tenantId, id);
    if (
      existing.version === 1 &&
      !verifyAuditHmac(
        existing.auditChecksum,
        'R12-F20',
        existing.tenantId,
        existing.id,
        existing.version,
        existing.status,
        existing.payload,
        'GENESIS'
      )
    ) {
      throw new ProdDomainError(
        409,
        'AUDIT_HMAC_MISMATCH',
        'Audit checksum verification failed'
      );
    }

    const nextTier = input.planTier ?? existing.payload.planTier;
    const nextConsumed = input.consumedUnits ?? existing.payload.consumedUnits;
    const includedUnits = PLAN_INCLUDED_UNITS[nextTier];
    const overageUnits = Math.max(0, nextConsumed - includedUnits);

    const nextPayload: BillingEntitlementPayload = {
      ...existing.payload,
      planTier: nextTier,
      includedUnits,
      consumedUnits: nextConsumed,
      overageUnits,
      overageCostCents: overageUnits * 2,
    };

    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: nextPayload,
      degradedFallback: this.isTenantDegraded(tenantId),
      latencyMs: Math.max(0, Math.round(performance.now() - startedAt)),
    });
  }

  public async deleteEntitlement(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamProgress(tenantId: string, id: string): Promise<string> {
    const rec = await this.getEntitlement(tenantId, id);
    return formatSseEvent('billing.entitlement.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      planTier: rec.payload.planTier,
      overageCostCents: rec.payload.overageCostCents,
      status: rec.status,
      version: rec.version,
      cloudEventType:
        'com.meridian.r12.stripe_usage_metering_self_serve_billing.v1',
      checksum: rec.auditChecksum,
    });
  }
}
