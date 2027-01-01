import { SocialDelivery } from './social-delivery';
import { PostisRuntime } from '@gitroom/backend/api/routes/prod-batch1/postis-runtime';
import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { performance } from 'perf_hooks';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import {
  assertAcyclicDag,
  Batch1PrismaClientLike,
  PostisPrismaEntityRepository,
  ProdDomainError,
  ProdEntityRecord,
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
  status: 'QUEUED' | 'COOLDOWN_DEFERRED' | 'PUBLISHED';
  postId?: string;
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
  private delivery?: SocialDelivery;
  private detach?: () => boolean;
  onApplicationBootstrap() {
    this.delivery = new SocialDelivery(this.prisma, this.runtime, this.repo);
    this.detach = this.runtime.registerConsumer(
      'R12-F01',
      (tenant, id, version) => this.delivery.enqueue(tenant, id, version)
    );
  }
  async onModuleDestroy() {
    this.detach?.();
    await this.delivery?.close();
  }
  constructor(
    private readonly prisma: PrismaService,
    private readonly runtime: PostisRuntime
  ) {
    const db = prisma as unknown as Batch1PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<SocialSchedulePayload>(
      'R12-F01',
      'com.meridian.r12.multi_channel_social_scheduler_20_nets.v1',
      () => db.postisCoreF01SocialSchedule,
      () => db.postisTenantQuotaLedger
    );
  }

  public setNetworkCooldown(
    tenantId: string,
    network: SocialNetwork,
    ms: number
  ) {
    return this.runtime.cooldown(tenantId, network, ms);
  }
  public async createSchedule(
    tenantId: string,
    actorId: string,
    input: CreateSocialScheduleInput
  ): Promise<{
    record: ProdEntityRecord<SocialSchedulePayload>;
    deduplicated: boolean;
  }> {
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

    const nowMs = Date.now();
    const channelPlans: ScheduleChannelPlan[] = [];

    for (const network of executionOrder as SocialNetwork[]) {
      const cooldownUntil =
        nowMs + (await this.runtime.cooldown(tenantId, network));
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
      idempotencyKey: createHash('sha256')
        .update(JSON.stringify([actorId, input.idempotencyKey.trim()]))
        .digest('hex'),
      status: 'SCHEDULED',
      payload: {
        campaignName: input.campaignName.trim(),
        content: input.content.trim(),
        networks: dedupedNetworks,
        executionOrder,
        channelPlans,
        scheduledAtIso: new Date(parsedDate).toISOString(),
        createdByActorId: actorId,
      },
      degradedFallback: false,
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

  public async updateSchedule(
    tenantId: string,
    id: string,
    input: UpdateSocialScheduleInput
  ): Promise<ProdEntityRecord<SocialSchedulePayload>> {
    const started = performance.now();
    const existing = await this.getSchedule(tenantId, id);
    if (
      existing.status === 'PUBLISHED' ||
      (existing.payload.channelPlans.some((p) => p.status === 'PUBLISHED') &&
        input.content !== undefined &&
        input.content !== existing.payload.content)
    )
      throw new ProdDomainError(
        409,
        'DELIVERED_CONTENT',
        'Published content cannot be changed'
      );
    if (input.status === 'PUBLISHED')
      throw new ProdDomainError(
        403,
        'WORKER_ONLY',
        'Only a confirmed delivery may mark a schedule published'
      );
    const time = Date.parse(
      input.scheduledAtIso ?? existing.payload.scheduledAtIso
    );
    if (!Number.isFinite(time))
      throw new ProdDomainError(400, 'INVALID_SCHEDULE_TIME', 'Invalid date');
    const channelPlans = await Promise.all(
      existing.payload.channelPlans.map(
        async (plan): Promise<ScheduleChannelPlan> => {
          if (plan.status === 'PUBLISHED') return plan;
          const { network } = plan;
          const ttl = await this.runtime.cooldown(tenantId, network);
          return {
            network,
            scheduledAtIso: new Date(
              ttl ? Math.max(time, Date.now() + ttl) : time
            ).toISOString(),
            status: ttl ? 'COOLDOWN_DEFERRED' : 'QUEUED',
          };
        }
      )
    );
    const nextPayload: SocialSchedulePayload = {
      ...existing.payload,
      content: input.content?.trim() || existing.payload.content,
      scheduledAtIso: new Date(time).toISOString(),
      channelPlans,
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
      degradedFallback: false,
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
}
