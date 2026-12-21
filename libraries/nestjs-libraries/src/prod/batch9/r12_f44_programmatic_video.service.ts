import { createHmac } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { performance } from 'perf_hooks';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { getValidatedSigningSecret } from '@gitroom/nestjs-libraries/security/postis-env';
import {
  formatSseEvent,
  PostisPrismaEntityRepository,
  ProdDomainError,
  ProdEntityRecord,
  TenantCircuitBreaker,
  TenantRateLimiter,
  verifyAuditHmac,
} from '../batch1/batch1.repository';
import { Batch9PrismaClientLike } from './r12_f41_agency_portal.service';

export interface ProgrammaticVideoJobPayload {
  contractVersion: 'internal.r09_video_hook.v1';
  ownerId: 'R12';
  crossRepoRefs: ['R09', 'R02', 'R38'];
  templateId: string;
  aspectRatio: '9:16' | '16:9' | '1:1';
  r38ScriptDigest: string;
  r2SignedUrlSignature: string;
  r2MediaTtlSeconds: number;
  renderDurationSec: number;
  withinSixtySecReelSla: boolean;
  retryCount: number;
  alertTriggered: boolean;
  createdByActorId: string;
}

export interface CreateProgrammaticVideoInput {
  idempotencyKey: string;
  templateId: string;
  aspectRatio: '9:16' | '16:9' | '1:1';
  scriptText: string;
  r2MediaTtlSeconds: number;
  renderDurationSec?: number;
}

export interface UpdateProgrammaticVideoInput {
  expectedVersion: number;
  status: 'QUEUED' | 'RENDERED' | 'RETRY_SCHEDULED' | 'FAILED';
  renderDurationSec?: number;
  retryCount?: number;
}

@Injectable()
export class R12F44ProgrammaticVideoService {
  private readonly repo: PostisPrismaEntityRepository<ProgrammaticVideoJobPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch9PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<ProgrammaticVideoJobPayload>(
      'R12-F44',
      'com.meridian.r12.r09_programmatic_video_template_hook.v1',
      () => db.postisProgrammaticVideoJobsF44,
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

  public async createVideoJob(
    tenantId: string,
    actorId: string,
    input: CreateProgrammaticVideoInput
  ): Promise<ProdEntityRecord<ProgrammaticVideoJobPayload>> {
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
        'R09_VIDEO_RENDER_DEGRADED_FAIL_CLOSED',
        'R09 programmatic video render pipeline is degraded'
      );
    }

    if (input.r2MediaTtlSeconds <= 0 || input.r2MediaTtlSeconds > 3600) {
      throw new ProdDomainError(
        400,
        'INVALID_R2_SIGNED_TTL',
        'Signed R2 media TTL must be between 1 and 3600 seconds'
      );
    }

    const secret = getValidatedSigningSecret();
    const r38ScriptDigest = createHmac('sha256', secret)
      .update(`${tenantId}|${input.templateId}|${input.scriptText}`)
      .digest('hex')
      .slice(0, 32);

    const r2SignedUrlSignature = createHmac('sha256', secret)
      .update(`${tenantId}|r2|${input.templateId}|${input.r2MediaTtlSeconds}`)
      .digest('hex');

    const renderDurationSec = input.renderDurationSec ?? 28;
    const latencyMs = Math.max(1, Math.round(performance.now() - start));
    const payload: ProgrammaticVideoJobPayload = {
      contractVersion: 'internal.r09_video_hook.v1',
      ownerId: 'R12',
      crossRepoRefs: ['R09', 'R02', 'R38'],
      templateId: input.templateId,
      aspectRatio: input.aspectRatio,
      r38ScriptDigest,
      r2SignedUrlSignature,
      r2MediaTtlSeconds: input.r2MediaTtlSeconds,
      renderDurationSec,
      withinSixtySecReelSla: renderDurationSec < 60,
      retryCount: 0,
      alertTriggered: false,
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: 'QUEUED',
        payload,
        degradedFallback: false,
        latencyMs,
      });
      return res.record;
    } catch (err) {
      this.circuitBreaker.recordFailure(tenantId);
      throw err;
    }
  }

  public async listJobs(
    tenantId: string
  ): Promise<ProdEntityRecord<ProgrammaticVideoJobPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getJob(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<ProgrammaticVideoJobPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'VIDEO_JOB_NOT_FOUND',
        `Programmatic video job "${id}" not found`
      );
    }
    if (
      rec.version === 1 &&
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F44',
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

  public async updateJob(
    tenantId: string,
    id: string,
    input: UpdateProgrammaticVideoInput
  ): Promise<ProdEntityRecord<ProgrammaticVideoJobPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.getJob(tenantId, id);
    const nextRetryCount = input.retryCount ?? existing.payload.retryCount;
    const renderDurationSec =
      input.renderDurationSec ?? existing.payload.renderDurationSec;

    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: {
        ...existing.payload,
        renderDurationSec,
        withinSixtySecReelSla: renderDurationSec < 60,
        retryCount: nextRetryCount,
        alertTriggered: input.status === 'FAILED' || nextRetryCount >= 3,
      },
      degradedFallback: input.status === 'RETRY_SCHEDULED',
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
    });
  }

  public async deleteJob(
    tenantId: string,
    id: string
  ): Promise<{ deleted: true; id: string }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    await this.repo.deleteEntity(tenantId, id);
    return { deleted: true, id };
  }

  public async streamJob(tenantId: string, id: string): Promise<string> {
    const rec = await this.getJob(tenantId, id);
    return formatSseEvent('programmatic.video.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      status: rec.status,
      templateId: rec.payload.templateId,
      withinSixtySecReelSla: rec.payload.withinSixtySecReelSla,
      alertTriggered: rec.payload.alertTriggered,
      version: rec.version,
    });
  }
}
