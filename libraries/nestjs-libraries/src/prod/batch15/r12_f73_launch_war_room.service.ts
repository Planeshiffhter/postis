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

export type WarRoomStatus =
  | 'COUNTDOWN_ARMED'
  | 'NTP_RESYNC_QUEUED'
  | 'LAUNCHED'
  | 'ABORTED';

export interface LaunchWarRoomPayload {
  contractVersion: 'internal.core.v1';
  ownerId: 'R12';
  eventName: string;
  scheduledLaunchIso: string;
  channelCount: number;
  clockSkewMs: number;
  meets2sSkewSla: boolean;
  ntpResyncEnabled: boolean;
  launchKeyVerified: boolean;
  launchDigestSha256: string;
  createdByActorId: string;
  cloudEventId: string;
}

export interface CreateLaunchWarRoomInput {
  idempotencyKey: string;
  eventName: string;
  scheduledLaunchIso: string;
  channelCount: number;
  clockSkewMs: number;
  ntpResyncEnabled?: boolean;
  armedForLaunch?: boolean;
  launchKeyVerified?: boolean;
}

export interface UpdateLaunchWarRoomInput {
  expectedVersion: number;
  status: WarRoomStatus;
}

@Injectable()
export class R12F73LaunchWarRoomService {
  private readonly repo: PostisPrismaEntityRepository<LaunchWarRoomPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch15PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<LaunchWarRoomPayload>(
      'R12-F73',
      'com.meridian.r12.live_event_launch_war_room.v1',
      () => db.postisLaunchWarRoomF73,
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

  public async armLaunchRoom(
    tenantId: string,
    actorId: string,
    input: CreateLaunchWarRoomInput
  ): Promise<{
    record: ProdEntityRecord<LaunchWarRoomPayload>;
    deduplicated: boolean;
  }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const started = performance.now();

    const armed = input.armedForLaunch ?? true;
    if (armed && !input.launchKeyVerified) {
      throw new ProdDomainError(
        403,
        'ROLE_LOCKED_LAUNCH_KEY_REQUIRED',
        'Arming a Live Launch War-Room requires a server-verified admin launch key'
      );
    }

    const meets2sSkewSla = Math.abs(input.clockSkewMs) <= 2000;
    const ntpResyncEnabled = Boolean(input.ntpResyncEnabled);
    if (!meets2sSkewSla && !ntpResyncEnabled) {
      throw new ProdDomainError(
        409,
        'CLOCK_SKEW_SLA_BREACH',
        `Clock skew ${input.clockSkewMs}ms exceeds <2000ms launch-window SLA; enable NTP worker resync`
      );
    }

    const degraded = this.isTenantDegraded(tenantId);
    const status: WarRoomStatus =
      !meets2sSkewSla || degraded ? 'NTP_RESYNC_QUEUED' : 'COUNTDOWN_ARMED';

    const launchDigestSha256 = createHash('sha256')
      .update(`${tenantId}|${input.eventName}|${input.scheduledLaunchIso}|${input.channelCount}`)
      .digest('hex');

    const cloudEvent = buildCloudEvent({
      type: 'com.meridian.r12.live_event_launch_war_room.v1',
      source: `/tenants/${tenantId}/war-room`,
      subject: input.idempotencyKey,
      tenantId,
      data: {
        eventName: input.eventName,
        clockSkewMs: input.clockSkewMs,
        status,
      },
    });

    const payload: LaunchWarRoomPayload = {
      contractVersion: 'internal.core.v1',
      ownerId: 'R12',
      eventName: input.eventName,
      scheduledLaunchIso: input.scheduledLaunchIso,
      channelCount: input.channelCount,
      clockSkewMs: input.clockSkewMs,
      meets2sSkewSla,
      ntpResyncEnabled,
      launchKeyVerified: Boolean(input.launchKeyVerified),
      launchDigestSha256,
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

  public listRooms(
    tenantId: string
  ): Promise<ProdEntityRecord<LaunchWarRoomPayload>[]> {
    return this.repo.listByTenant(tenantId);
  }

  public getRoom(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<LaunchWarRoomPayload>> {
    return this.repo.getById(tenantId, id);
  }

  public async updateRoom(
    tenantId: string,
    id: string,
    input: UpdateLaunchWarRoomInput
  ): Promise<ProdEntityRecord<LaunchWarRoomPayload>> {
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

  public deleteRoom(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamRoom(tenantId: string, id: string): Promise<string> {
    const rec = await this.repo.getById(tenantId, id);
    return (
      formatSseEvent('war_room.countdown', {
        id: rec.id,
        status: rec.status,
        eventName: rec.payload.eventName,
        meets2sSkewSla: rec.payload.meets2sSkewSla,
      }) + formatSseEvent('done', { id: rec.id, checksum: rec.auditChecksum })
    );
  }
}
