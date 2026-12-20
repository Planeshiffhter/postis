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
import { Batch16PrismaClientLike } from './r12_f76_best_time_ml.service';

export type MeridianRevosStatus =
  | 'SUITE_SYNCED'
  | 'DEGRADED_LOCAL_QUEUE'
  | 'PARTNER_RECONCILED'
  | 'ARCHIVED';

export interface MeridianRevosPayload {
  contractVersion: 'internal.core.v1';
  ownerId: 'R12';
  eventType: string;
  r22SsoVerified: true;
  connectedPartners: string[];
  offlinePartners: string[];
  suiteParityPct: number;
  blueprintDigestSha256: string;
  createdByActorId: string;
  cloudEventId: string;
}

export interface CreateMeridianRevosInput {
  idempotencyKey: string;
  eventType: string;
  r22SsoVerified: boolean;
  connectedPartners: Array<'R20' | 'R21' | 'R22' | 'R26' | 'R29'>;
  offlinePartners?: Array<'R20' | 'R21' | 'R22' | 'R26' | 'R29'>;
}

export interface UpdateMeridianRevosInput {
  expectedVersion: number;
  status: MeridianRevosStatus;
}

@Injectable()
export class R12F78MeridianRevosBlueprintService {
  private readonly repo: PostisPrismaEntityRepository<MeridianRevosPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch16PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<MeridianRevosPayload>(
      'R12-F78',
      'com.meridian.r12.meridian_revos_blueprint.v1',
      () => db.postisMeridianRevosBlueprintF78,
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

  public async emitSuiteEvent(
    tenantId: string,
    actorId: string,
    input: CreateMeridianRevosInput
  ): Promise<{
    record: ProdEntityRecord<MeridianRevosPayload>;
    deduplicated: boolean;
  }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const started = performance.now();

    if (!input.eventType.startsWith('r12.')) {
      throw new ProdDomainError(
        400,
        'INVALID_CLOUDEVENT_PREFIX',
        'Meridian Revenue-OS suite events must use the canonical r12.* namespace'
      );
    }

    if (!input.r22SsoVerified) {
      throw new ProdDomainError(
        403,
        'R22_SSO_REQUIRED',
        'Unified P1 Meridian Revenue-OS blueprint requires verified R22 SSO/ReBAC context'
      );
    }

    const degraded = this.isTenantDegraded(tenantId);
    const offlinePartners = input.offlinePartners ?? [];
    const hasOffline = offlinePartners.length > 0 || degraded;
    const status: MeridianRevosStatus = hasOffline
      ? 'DEGRADED_LOCAL_QUEUE'
      : 'SUITE_SYNCED';

    const suiteParityPct = Math.round(
      (input.connectedPartners.length / 5) * 100
    );

    const blueprintDigestSha256 = createHash('sha256')
      .update(`${tenantId}|${input.eventType}|${input.connectedPartners.join(',')}`)
      .digest('hex');

    const cloudEvent = buildCloudEvent({
      type: input.eventType,
      source: `/tenants/${tenantId}/meridian-revos`,
      subject: input.idempotencyKey,
      tenantId,
      data: {
        connectedPartners: input.connectedPartners,
        offlinePartners,
        suiteParityPct,
        status,
      },
    });

    const payload: MeridianRevosPayload = {
      contractVersion: 'internal.core.v1',
      ownerId: 'R12',
      eventType: input.eventType,
      r22SsoVerified: true,
      connectedPartners: input.connectedPartners,
      offlinePartners,
      suiteParityPct,
      blueprintDigestSha256,
      createdByActorId: actorId,
      cloudEventId: cloudEvent.id,
    };

    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    const res = await this.repo.createIdempotent({
      tenantId,
      idempotencyKey: input.idempotencyKey,
      status,
      payload,
      degradedFallback: hasOffline,
      latencyMs,
      quotaCost: 1,
    });
    return { record: res.record, deduplicated: res.deduplicated };
  }

  public listEvents(
    tenantId: string
  ): Promise<ProdEntityRecord<MeridianRevosPayload>[]> {
    return this.repo.listByTenant(tenantId);
  }

  public getEvent(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<MeridianRevosPayload>> {
    return this.repo.getById(tenantId, id);
  }

  public async updateEvent(
    tenantId: string,
    id: string,
    input: UpdateMeridianRevosInput
  ): Promise<ProdEntityRecord<MeridianRevosPayload>> {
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

  public deleteEvent(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamEvent(tenantId: string, id: string): Promise<string> {
    const rec = await this.repo.getById(tenantId, id);
    return (
      formatSseEvent('meridian_revos.event', {
        id: rec.id,
        status: rec.status,
        eventType: rec.payload.eventType,
        suiteParityPct: rec.payload.suiteParityPct,
      }) + formatSseEvent('done', { id: rec.id, checksum: rec.auditChecksum })
    );
  }
}
