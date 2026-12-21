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
  ProdDomainError,
  ProdEntityRecord,
} from '../batch1/batch1.repository';
import { Batch14PrismaClientLike } from './r12_f66_wcag_alt_caption.service';

export type AgencyBillingStatus =
  | 'INVOICE_DRAFTED'
  | 'SYNCED_TO_R20'
  | 'DISPUTE_UNDER_REVIEW'
  | 'PAID';

export interface AgencyBrandBillingPayload {
  contractVersion: 'internal.core.v1';
  ownerId: 'R12';
  clientBrandId: string;
  billingPeriod: string;
  usageUnits: number;
  unitCostUsd: number;
  baseCostUsd: number;
  markupPct: number;
  markupUsd: number;
  totalClientInvoiceUsd: number;
  r20InvoiceRef: string;
  brandAuditLogSha256: string;
  createdByActorId: string;
  cloudEventId: string;
}

export interface CreateAgencyBrandBillingInput {
  idempotencyKey: string;
  clientBrandId: string;
  billingPeriod: string;
  usageUnits: number;
  unitCostUsd: number;
  markupPct: number;
}

export interface UpdateAgencyBrandBillingInput {
  expectedVersion: number;
  status: AgencyBillingStatus;
}

@Injectable()
export class R12F68AgencyBrandBillingService {
  private readonly repo: PostisPrismaEntityRepository<AgencyBrandBillingPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch14PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<AgencyBrandBillingPayload>(
      'R12-F68',
      'com.meridian.r12.agency_multi_brand_billing.v1',
      () => db.postisAgencyBrandBillingF68,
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

  public async createBrandInvoice(
    tenantId: string,
    actorId: string,
    input: CreateAgencyBrandBillingInput
  ): Promise<{
    record: ProdEntityRecord<AgencyBrandBillingPayload>;
    deduplicated: boolean;
  }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const started = performance.now();

    if (input.markupPct < 0 || input.markupPct > 300) {
      throw new ProdDomainError(
        400,
        'INVALID_MARKUP_PCT',
        'Agency markup percentage must be between 0% and 300%'
      );
    }

    const baseCostUsd = Number(
      (input.usageUnits * input.unitCostUsd).toFixed(2)
    );
    const markupUsd = Number(
      ((baseCostUsd * input.markupPct) / 100).toFixed(2)
    );
    const totalClientInvoiceUsd = Number((baseCostUsd + markupUsd).toFixed(2));
    const degraded = this.isTenantDegraded(tenantId);
    const status: AgencyBillingStatus = degraded
      ? 'INVOICE_DRAFTED'
      : 'SYNCED_TO_R20';

    const brandAuditLogSha256 = createHash('sha256').update(
      `${tenantId}|${input.clientBrandId}|${input.billingPeriod}|${input.usageUnits}|${baseCostUsd}|${markupUsd}|${totalClientInvoiceUsd}`
    ).digest('hex');
    const r20InvoiceRef = `r20-inv-${brandAuditLogSha256.slice(0, 12)}`;

    const cloudEvent = buildCloudEvent({ type: 'com.meridian.r12.agency_multi_brand_billing.v1', source: `/tenants/${tenantId}/agency-billing`, subject: input.idempotencyKey, tenantId, data: {
        clientBrandId: input.clientBrandId,
        billingPeriod: input.billingPeriod,
        totalClientInvoiceUsd,
        status,
      } });

    const payload: AgencyBrandBillingPayload = {
      contractVersion: 'internal.core.v1',
      ownerId: 'R12',
      clientBrandId: input.clientBrandId,
      billingPeriod: input.billingPeriod,
      usageUnits: input.usageUnits,
      unitCostUsd: input.unitCostUsd,
      baseCostUsd,
      markupPct: input.markupPct,
      markupUsd,
      totalClientInvoiceUsd,
      r20InvoiceRef,
      brandAuditLogSha256,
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

  public listInvoices(
    tenantId: string
  ): Promise<ProdEntityRecord<AgencyBrandBillingPayload>[]> {
    return this.repo.listByTenant(tenantId);
  }

  public getInvoice(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<AgencyBrandBillingPayload>> {
    return this.repo.getById(tenantId, id);
  }

  public async updateInvoice(
    tenantId: string,
    id: string,
    input: UpdateAgencyBrandBillingInput
  ): Promise<ProdEntityRecord<AgencyBrandBillingPayload>> {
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

  public deleteInvoice(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamInvoice(tenantId: string, id: string): Promise<string> {
    const rec = await this.repo.getById(tenantId, id);
    return (
      formatSseEvent('agency_billing.ledger', {
        id: rec.id,
        status: rec.status,
        clientBrandId: rec.payload.clientBrandId,
        totalClientInvoiceUsd: rec.payload.totalClientInvoiceUsd,
        brandAuditLogSha256: rec.payload.brandAuditLogSha256,
      }) + formatSseEvent('done', { id: rec.id, checksum: rec.auditChecksum })
    );
  }
}
