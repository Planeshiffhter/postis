import { randomUUID } from 'crypto';
import { Injectable } from '@nestjs/common';
import { performance } from 'perf_hooks';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import {
  Batch1PrismaClientLike,
  formatSseEvent,
  PostisPrismaEntityRepository,
  ProdDomainError,
  ProdEntityRecord,
  TenantCircuitBreaker,
  TenantRateLimiter,
} from './batch1.repository';

export type VideoAspectRatio = '9:16' | '1:1' | '16:9';

export interface VideoRenderAsset {
  assetId: string;
  jobId: string;
  tenantId: string;
  sceneIndex: number;
  caption: string;
  durationSec: number;
}

export interface ShortFormVideoJobPayload {
  title: string;
  aspectRatio: VideoAspectRatio;
  durationSec: number;
  lamportClock: number;
  assetIds: string[];
  renderProfile: 'R09_R17_GPU' | 'LOCAL_FFMPEG_FALLBACK';
  createdByActorId: string;
}

export interface CreateVideoJobInput {
  idempotencyKey: string;
  title: string;
  aspectRatio: VideoAspectRatio;
  scenes: Array<{ caption: string; durationSec: number }>;
  latencyMs?: number;
}

export interface UpdateVideoJobInput {
  expectedVersion: number;
  status?: 'QUEUED' | 'RENDERING' | 'READY' | 'FAILED';
  title?: string;
}

@Injectable()
export class R12F03ShortFormVideoGenService {
  private readonly db: Batch1PrismaClientLike;
  private readonly repo: PostisPrismaEntityRepository<ShortFormVideoJobPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    this.db = prisma as unknown as Batch1PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<ShortFormVideoJobPayload>(
      'R12-F03',
      'com.meridian.r12.r09_r17_automated_short_form_video_gen.v1',
      () => this.db.postisCoreF03ShortFormVideoJob,
      () => this.db.postisTenantQuotaLedger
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

  public async createVideoJob(
    tenantId: string,
    actorId: string,
    input: CreateVideoJobInput
  ): Promise<{
    record: ProdEntityRecord<ShortFormVideoJobPayload>;
    deduplicated: boolean;
  }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const started = performance.now();

    let totalDurationSec = 0;
    for (const scene of input.scenes) {
      totalDurationSec += scene.durationSec;
    }

    const degraded = this.isTenantDegraded(tenantId);
    const measuredLatencyMs = Math.max(
      1,
      Math.round(performance.now() - started)
    );
    const provisionalAssetIds = input.scenes.map(() => randomUUID());

    const result = await this.repo.createIdempotent({
      tenantId,
      idempotencyKey: input.idempotencyKey.trim(),
      status: degraded ? 'DEGRADED_QUEUED' : 'QUEUED',
      payload: {
        title: input.title.trim(),
        aspectRatio: input.aspectRatio,
        durationSec: totalDurationSec,
        lamportClock: 1,
        assetIds: provisionalAssetIds,
        renderProfile: degraded ? 'LOCAL_FFMPEG_FALLBACK' : 'R09_R17_GPU',
        createdByActorId: actorId,
      },
      degradedFallback: degraded,
      latencyMs: measuredLatencyMs,
      quotaCost: Math.ceil(totalDurationSec / 10),
    });

    if (!result.deduplicated) {
      for (let idx = 0; idx < input.scenes.length; idx++) {
        const scene = input.scenes[idx];
        await this.db.postisCoreF03VideoAsset.create({
          data: {
            id: provisionalAssetIds[idx],
            tenant_id: tenantId,
            job_id: result.record.id,
            scene_index: idx,
            caption: scene.caption.trim(),
            duration_sec: scene.durationSec,
          },
        });
      }
    }

    return result;
  }

  public listVideoJobs(
    tenantId: string
  ): Promise<ProdEntityRecord<ShortFormVideoJobPayload>[]> {
    return this.repo.listByTenant(tenantId);
  }

  public async listActiveAssets(tenantId: string): Promise<VideoRenderAsset[]> {
    const rows = await this.db.postisCoreF03VideoAsset.findMany({
      where: { tenant_id: tenantId, deleted_at: null },
    });
    return rows.map((r) => ({
      assetId: r.id,
      jobId: r.job_id,
      tenantId: r.tenant_id,
      sceneIndex: r.scene_index,
      caption: r.caption,
      durationSec: r.duration_sec,
    }));
  }

  public async getVideoJob(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<ShortFormVideoJobPayload>> {
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'VIDEO_JOB_NOT_FOUND',
        `Video job "${id}" not found`
      );
    }
    return rec;
  }

  public async streamProgress(tenantId: string, id: string): Promise<string> {
    const rec = await this.getVideoJob(tenantId, id);
    return (
      formatSseEvent('progress', {
        featureId: 'R12-F03',
        entityId: rec.id,
        status: rec.status,
        lamportClock: rec.payload.lamportClock,
        renderProfile: rec.payload.renderProfile,
      }) +
      formatSseEvent('done', { entityId: rec.id, checksum: rec.auditChecksum })
    );
  }

  public async updateVideoJob(
    tenantId: string,
    id: string,
    input: UpdateVideoJobInput
  ): Promise<ProdEntityRecord<ShortFormVideoJobPayload>> {
    const started = performance.now();
    const existing = await this.getVideoJob(tenantId, id);
    const measuredLatencyMs = Math.max(
      1,
      Math.round(performance.now() - started)
    );

    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status ?? existing.status,
      payload: {
        ...existing.payload,
        title: input.title?.trim() || existing.payload.title,
        lamportClock: existing.payload.lamportClock + 1,
      },
      degradedFallback: this.isTenantDegraded(tenantId),
      latencyMs: measuredLatencyMs,
    });
  }

  /**
   * Cascading Prisma delete: tombstones the job AND permanently deletes all child
   * rows in postis_core_f03_video_assets so recomputing never resurrects them.
   */
  public async deleteJobAndAssets(
    tenantId: string,
    id: string
  ): Promise<{
    deleted: boolean;
    cascadedAssetsDeleted: number;
    quotaConsumed: number;
  }> {
    await this.getVideoJob(tenantId, id);
    const res = await this.repo.deleteEntity(tenantId, id);
    const deletedAssets = await this.db.postisCoreF03VideoAsset.deleteMany({
      where: { tenant_id: tenantId, job_id: id },
    });
    return {
      deleted: res.deleted,
      cascadedAssetsDeleted: deletedAssets.count,
      quotaConsumed: res.quotaConsumed,
    };
  }

  public getQuotaConsumed(tenantId: string): Promise<number> {
    return this.repo.getQuotaConsumed(tenantId);
  }
}
