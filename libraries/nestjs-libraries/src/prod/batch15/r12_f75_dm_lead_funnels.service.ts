import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { performance } from 'node:perf_hooks';
import { PrismaService } from '../../database/prisma/prisma.service';
import {
  buildCloudEvent,
  formatSseEvent,
  PostisPrismaEntityRepository,
  ProdDomainError,
  ProdEntityRecord,
  TenantCircuitBreaker,
  TenantRateLimiter,
} from '../batch1/batch1.repository';
import { Batch15PrismaClientLike } from './r12_f71_utm_taxonomy.service';

export type DmFunnelStatus =
  | 'FUNNEL_ACTIVE'
  | 'PACED_QUEUE_ACTIVE'
  | 'PAUSED'
  | 'ARCHIVED';

export interface DmLeadFunnelPayload {
  contractVersion: 'internal.core.v1';
  ownerId: 'R12';
  platform: 'instagram' | 'x';
  triggerKeyword: string;
  r29LeadMagnetUrl: string;
  r26CrmCampaignId: string;
  hourlyDmCap: number;
  pacedQueueActive: boolean;
  funnelDigestSha256: string;
  createdByActorId: string;
  cloudEventId: string;
}

export interface CreateDmLeadFunnelInput {
  idempotencyKey: string;
  platform: 'instagram' | 'x';
  triggerKeyword: string;
  r29LeadMagnetUrl: string;
  r26CrmCampaignId: string;
  hourlyDmCap: number;
  igRateLimitNearCap?: boolean;
}

export interface UpdateDmLeadFunnelInput {
  expectedVersion: number;
  status: DmFunnelStatus;
}

const MAX_PLATFORM_HOURLY_DM_CAP = 200;

@Injectable()
export class R12F75DmLeadFunnelsService {
  private readonly repo: PostisPrismaEntityRepository<DmLeadFunnelPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch15PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<DmLeadFunnelPayload>(
      'R12-F75',
      'com.meridian.r12.automated_dm_lead_magnet_funnels.v1',
      () => db.postisDmLeadFunnelsF75,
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

  public async createFunnel(
    tenantId: string,
    actorId: string,
    input: CreateDmLeadFunnelInput
  ): Promise<{
    record: ProdEntityRecord<DmLeadFunnelPayload>;
    deduplicated: boolean;
  }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const started = performance.now();

    if (
      input.hourlyDmCap < 1 ||
      input.hourlyDmCap > MAX_PLATFORM_HOURLY_DM_CAP
    ) {
      throw new ProdDomainError(
        400,
        'PLATFORM_ANTISPAM_CAP_EXCEEDED',
        `hourlyDmCap must be between 1 and ${MAX_PLATFORM_HOURLY_DM_CAP} to respect platform anti-spam caps`
      );
    }

    const degraded = this.isTenantDegraded(tenantId);
    const pacedQueueActive = Boolean(input.igRateLimitNearCap || degraded);
    const status: DmFunnelStatus = pacedQueueActive
      ? 'PACED_QUEUE_ACTIVE'
      : 'FUNNEL_ACTIVE';

    const normalizedKeyword = input.triggerKeyword.trim().toUpperCase();
    const funnelDigestSha256 = createHash('sha256')
      .update(`${tenantId}|${input.platform}|${normalizedKeyword}|${input.r29LeadMagnetUrl}`)
      .digest('hex');

    const cloudEvent = buildCloudEvent({
      type: 'com.meridian.r12.automated_dm_lead_magnet_funnels.v1',
      source: `/tenants/${tenantId}/dm-funnels`,
      subject: input.idempotencyKey,
      tenantId,
      data: {
        platform: input.platform,
        triggerKeyword: normalizedKeyword,
        pacedQueueActive,
        status,
      },
    });

    const payload: DmLeadFunnelPayload = {
      contractVersion: 'internal.core.v1',
      ownerId: 'R12',
      platform: input.platform,
      triggerKeyword: normalizedKeyword,
      r29LeadMagnetUrl: input.r29LeadMagnetUrl,
      r26CrmCampaignId: input.r26CrmCampaignId,
      hourlyDmCap: input.hourlyDmCap,
      pacedQueueActive,
      funnelDigestSha256,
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

  public listFunnels(
    tenantId: string
  ): Promise<ProdEntityRecord<DmLeadFunnelPayload>[]> {
    return this.repo.listByTenant(tenantId);
  }

  public getFunnel(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<DmLeadFunnelPayload>> {
    return this.repo.getById(tenantId, id);
  }

  public async updateFunnel(
    tenantId: string,
    id: string,
    input: UpdateDmLeadFunnelInput
  ): Promise<ProdEntityRecord<DmLeadFunnelPayload>> {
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

  public deleteFunnel(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamFunnel(tenantId: string, id: string): Promise<string> {
    const rec = await this.repo.getById(tenantId, id);
    return (
      formatSseEvent('dm_funnel.paced', {
        id: rec.id,
        status: rec.status,
        triggerKeyword: rec.payload.triggerKeyword,
        pacedQueueActive: rec.payload.pacedQueueActive,
      }) + formatSseEvent('done', { id: rec.id, checksum: rec.auditChecksum })
    );
  }
}
