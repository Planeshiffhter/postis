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

export type PostizMcpToolName =
  | 'clip_video_ffmpeg'
  | 'generate_channel_variants'
  | 'schedule_publish_queue'
  | 'fetch_engagement_metrics'
  | 'bind_attribution_links';

export type AutonomousExecStatus =
  | 'HITL_PREVIEW_PENDING'
  | 'APPROVED_QUEUED'
  | 'PAUSED'
  | 'CANCELLED';

export interface AutonomousNlExecPayload {
  contractVersion: 'internal.core.v1';
  ownerId: 'R12';
  postSlotId: string;
  naturalLanguageBrief: string;
  mcpTools: PostizMcpToolName[];
  maxPostsPerDay: number;
  requestedPostCount: number;
  brandPolicyLintPassed: boolean;
  hitlApproved: boolean;
  executionDigestSha256: string;
  createdByActorId: string;
  cloudEventId: string;
}

export interface CreateAutonomousNlExecInput {
  idempotencyKey: string;
  postSlotId: string;
  naturalLanguageBrief: string;
  mcpTools: PostizMcpToolName[];
  maxPostsPerDay: number;
  requestedPostCount: number;
  brandPolicyLintPassed: boolean;
  hitlApproved?: boolean;
}

export interface UpdateAutonomousNlExecInput {
  expectedVersion: number;
  status: AutonomousExecStatus;
}

@Injectable()
export class R12F80AutonomousNlExecService {
  private readonly repo: PostisPrismaEntityRepository<AutonomousNlExecPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch16PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<AutonomousNlExecPayload>(
      'R12-F80',
      'com.meridian.r12.autonomous_nl_ai_execution.v1',
      () => db.postisAutonomousNlExecF80,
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

  public async planAutonomousRun(
    tenantId: string,
    actorId: string,
    input: CreateAutonomousNlExecInput
  ): Promise<{
    record: ProdEntityRecord<AutonomousNlExecPayload>;
    deduplicated: boolean;
  }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const started = performance.now();

    if (!input.brandPolicyLintPassed) {
      throw new ProdDomainError(
        400,
        'BRAND_POLICY_LINT_FAILED',
        'Autonomous AI execution requires brand_policy_lint: true before queueing'
      );
    }

    if (input.requestedPostCount > input.maxPostsPerDay) {
      throw new ProdDomainError(
        429,
        'DAILY_POST_BUDGET_EXCEEDED',
        `Requested ${input.requestedPostCount} posts exceeds max_posts_per_day cap (${input.maxPostsPerDay})`
      );
    }

    const degraded = this.isTenantDegraded(tenantId);
    const hitlApproved = Boolean(input.hitlApproved);
    const status: AutonomousExecStatus =
      hitlApproved && !degraded ? 'APPROVED_QUEUED' : 'HITL_PREVIEW_PENDING';

    const executionDigestSha256 = createHash('sha256')
      .update(`${tenantId}|${input.postSlotId}|${input.mcpTools.join(',')}|${input.naturalLanguageBrief}`)
      .digest('hex');

    const cloudEvent = buildCloudEvent({
      type: 'com.meridian.r12.autonomous_nl_ai_execution.v1',
      source: `/tenants/${tenantId}/autonomous-nl-exec`,
      subject: input.postSlotId,
      tenantId,
      data: {
        postSlotId: input.postSlotId,
        mcpTools: input.mcpTools,
        hitlApproved,
        status,
      },
    });

    const payload: AutonomousNlExecPayload = {
      contractVersion: 'internal.core.v1',
      ownerId: 'R12',
      postSlotId: input.postSlotId,
      naturalLanguageBrief: input.naturalLanguageBrief,
      mcpTools: input.mcpTools,
      maxPostsPerDay: input.maxPostsPerDay,
      requestedPostCount: input.requestedPostCount,
      brandPolicyLintPassed: true,
      hitlApproved,
      executionDigestSha256,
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

  public listRuns(
    tenantId: string
  ): Promise<ProdEntityRecord<AutonomousNlExecPayload>[]> {
    return this.repo.listByTenant(tenantId);
  }

  public getRun(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<AutonomousNlExecPayload>> {
    return this.repo.getById(tenantId, id);
  }

  public async updateRun(
    tenantId: string,
    id: string,
    input: UpdateAutonomousNlExecInput
  ): Promise<ProdEntityRecord<AutonomousNlExecPayload>> {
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

  public deleteRun(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamRun(tenantId: string, id: string): Promise<string> {
    const rec = await this.repo.getById(tenantId, id);
    return (
      formatSseEvent('autonomous_nl.plan', {
        id: rec.id,
        status: rec.status,
        postSlotId: rec.payload.postSlotId,
        hitlApproved: rec.payload.hitlApproved,
      }) + formatSseEvent('done', { id: rec.id, checksum: rec.auditChecksum })
    );
  }
}
