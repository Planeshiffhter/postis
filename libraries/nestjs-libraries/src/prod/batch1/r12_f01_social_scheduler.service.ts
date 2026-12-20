import { Injectable } from '@nestjs/common';
import { performance } from 'perf_hooks';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import {
  assertAcyclicDag,
  Batch1PrismaClientLike,
  formatSseEvent,
  PostisPrismaEntityRepository,
  ProdDomainError,
  ProdEntityRecord,
  TenantCircuitBreaker,
  TenantRateLimiter,
  verifyAuditHmac,
} from './batch1.repository';

export const SUPPORTED_SOCIAL_NETWORKS = [
  'x',
  'linkedin',
  'instagram',
  'tiktok',
  'youtube',
  'threads',
  'bluesky',
  'mastodon',
  'facebook',
  'pinterest',
  'reddit',
  'discord',
  'slack',
  'telegram',
  'medium',
  'devto',
  'hashnode',
  'dribbble',
  'wordpress',
  'ghost',
  'lemmy',
  'vk',
  'weibo',
  'line',
] as const;

export type SocialNetwork = (typeof SUPPORTED_SOCIAL_NETWORKS)[number];

export interface ScheduleChannelPlan {
  network: SocialNetwork;
  status: 'QUEUED' | 'COOLDOWN_DEFERRED' | 'DEGRADED_LOCAL_QUEUE';
  scheduledAtIso: string;
  cooldownReason?: string;
}

export interface SocialSchedulePayload {
  campaignName: string;
  content: string;
  networks: SocialNetwork[];
  executionOrder: string[];
  channelPlans: ScheduleChannelPlan[];
  scheduledAtIso: string;
  createdByActorId: string;
}

export interface CreateSocialScheduleInput {
  idempotencyKey: string;
  campaignName: string;
  content: string;
  networks: string[];
  scheduledAtIso: string;
  dependencies?: Array<{ from: string; to: string }>;
  latencyMs?: number;
}

export interface UpdateSocialScheduleInput {
  expectedVersion: number;
  content?: string;
  scheduledAtIso?: string;
  status?: 'SCHEDULED' | 'PAUSED' | 'PUBLISHED';
}

const NETWORK_SET = new Set<string>(SUPPORTED_SOCIAL_NETWORKS);

@Injectable()
export class R12F01SocialSchedulerService {
  private readonly repo: PostisPrismaEntityRepository<SocialSchedulePayload>;
  private readonly degradedTenants = new Set<string>();
  private readonly networkCooldownUntil = new Map<string, number>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch1PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<SocialSchedulePayload>(
      'R12-F01',
      'com.meridian.r12.multi_channel_social_scheduler_20_nets.v1',
      () => db.postisCoreF01SocialSchedule,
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

  public setNetworkCooldown(
    tenantId: string,
    network: SocialNetwork,
    cooldownMs: number
  ): void {
    this.networkCooldownUntil.set(
      `${tenantId}::${network}`,
      Date.now() + Math.max(0, cooldownMs)
    );
  }

  public async createSchedule(
    tenantId: string,
    actorId: string,
    input: CreateSocialScheduleInput
  ): Promise<{
    record: ProdEntityRecord<SocialSchedulePayload>;
    deduplicated: boolean;
  }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const started = performance.now();

    const dedupedNetworks: SocialNetwork[] = [];
    for (const rawNet of input.networks) {
      const normalized = rawNet.trim().toLowerCase();
      if (!NETWORK_SET.has(normalized)) {
        throw new ProdDomainError(
          400,
          'UNSUPPORTED_NETWORK',
          `Unsupported social network "${rawNet}"`
        );
      }
      if (!dedupedNetworks.includes(normalized as SocialNetwork)) {
        dedupedNetworks.push(normalized as SocialNetwork);
      }
    }

    const parsedDate = Date.parse(input.scheduledAtIso);
    if (Number.isNaN(parsedDate)) {
      throw new ProdDomainError(
        400,
        'INVALID_SCHEDULE_TIME',
        'scheduledAtIso must be a valid ISO-8601 timestamp'
      );
    }

    const executionOrder = assertAcyclicDag(
      dedupedNetworks,
      input.dependencies ?? []
    );

    const degraded = this.isTenantDegraded(tenantId);
    const nowMs = Date.now();
    const channelPlans: ScheduleChannelPlan[] = [];

    for (const network of executionOrder as SocialNetwork[]) {
      const cooldownUntil =
        this.networkCooldownUntil.get(`${tenantId}::${network}`) ?? 0;
      if (cooldownUntil > nowMs) {
        const deferredAt = new Date(
          Math.max(parsedDate, cooldownUntil)
        ).toISOString();
        channelPlans.push({
          network,
          status: 'COOLDOWN_DEFERRED',
          scheduledAtIso: deferredAt,
          cooldownReason: `Rate-limit cooldown active until ${new Date(
            cooldownUntil
          ).toISOString()}`,
        });
      } else if (degraded) {
        channelPlans.push({
          network,
          status: 'DEGRADED_LOCAL_QUEUE',
          scheduledAtIso: new Date(parsedDate).toISOString(),
        });
      } else {
        channelPlans.push({
          network,
          status: 'QUEUED',
          scheduledAtIso: new Date(parsedDate).toISOString(),
        });
      }
    }

    const measuredLatencyMs = Math.max(
      1,
      Math.round(performance.now() - started)
    );

    return this.repo.createIdempotent({
      tenantId,
      idempotencyKey: input.idempotencyKey.trim(),
      status: degraded ? 'DEGRADED_QUEUED' : 'SCHEDULED',
      payload: {
        campaignName: input.campaignName.trim(),
        content: input.content.trim(),
        networks: dedupedNetworks,
        executionOrder,
        channelPlans,
        scheduledAtIso: new Date(parsedDate).toISOString(),
        createdByActorId: actorId,
      },
      degradedFallback: degraded,
      latencyMs: measuredLatencyMs,
      quotaCost: dedupedNetworks.length,
    });
  }

  public listSchedules(
    tenantId: string
  ): Promise<ProdEntityRecord<SocialSchedulePayload>[]> {
    return this.repo.listByTenant(tenantId);
  }

  public async getSchedule(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<SocialSchedulePayload>> {
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'SCHEDULE_NOT_FOUND',
        `Schedule "${id}" not found`
      );
    }
    return rec;
  }

  public async streamProgress(tenantId: string, id: string): Promise<string> {
    const rec = await this.getSchedule(tenantId, id);
    return (
      formatSseEvent('progress', {
        featureId: 'R12-F01',
        entityId: rec.id,
        status: rec.status,
        version: rec.version,
        channels: rec.payload.channelPlans.length,
        degradedFallback: rec.degradedFallback,
      }) +
      formatSseEvent('done', { entityId: rec.id, checksum: rec.auditChecksum })
    );
  }

  public async updateSchedule(
    tenantId: string,
    id: string,
    input: UpdateSocialScheduleInput
  ): Promise<ProdEntityRecord<SocialSchedulePayload>> {
    const started = performance.now();
    const existing = await this.getSchedule(tenantId, id);
    const nextPayload: SocialSchedulePayload = {
      ...existing.payload,
      content: input.content?.trim() || existing.payload.content,
      scheduledAtIso: input.scheduledAtIso || existing.payload.scheduledAtIso,
    };
    const measuredLatencyMs = Math.max(
      1,
      Math.round(performance.now() - started)
    );

    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status ?? existing.status,
      payload: nextPayload,
      degradedFallback: this.isTenantDegraded(tenantId),
      latencyMs: measuredLatencyMs,
    });
  }

  public deleteSchedule(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    return this.repo.deleteEntity(tenantId, id);
  }

  public getQuotaConsumed(tenantId: string): Promise<number> {
    return this.repo.getQuotaConsumed(tenantId);
  }

  public verifyChecksum(
    record: ProdEntityRecord<SocialSchedulePayload>,
    previousChecksum = 'GENESIS'
  ): boolean {
    return verifyAuditHmac(
      record.auditChecksum,
      'R12-F01',
      record.tenantId,
      record.id,
      record.version,
      record.status,
      record.payload,
      previousChecksum
    );
  }
}
