import { PostisRuntime } from '@gitroom/backend/api/routes/prod-batch1/postis-runtime';
import { Optional } from '@nestjs/common';
import { renderVideo, objectKey, RenderStorage } from './video-render';
import { createHash } from 'node:crypto';
import { randomUUID } from 'crypto';
import { Injectable } from '@nestjs/common';
import { performance } from 'perf_hooks';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import {
  Batch1PrismaClientLike,
  PostisPrismaEntityRepository,
  ProdDomainError,
  ProdEntityRecord,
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
  outputKey?: string;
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
  private storage?: RenderStorage;
  private busy = false;
  onApplicationBootstrap() {
    if (!this.runtime || !process.env.POSTIS_RENDER_BUCKET) return;
    this.storage = new RenderStorage();
    this.runtime.renderNext = () => this.renderNext();
  }
  onModuleDestroy() {
    if (this.runtime) this.runtime.renderNext = undefined;
    this.storage?.close();
  }
  async renderNext() {
    if (this.busy || !this.storage) return;
    this.busy = true;
    try {
      const next = await this.prisma.postisCoreF03ShortFormVideoJob.findFirst({
        where: {
          deleted_at: null,
          OR: [
            { status: 'QUEUED' },
            {
              status: 'RENDERING',
              updated_at: { lt: new Date(Date.now() - 300000) },
            },
          ],
        },
        orderBy: { updated_at: 'asc' },
      });
      if (!next) return;
      const { tenant_id: tenantId, id } = next;
      const source = await this.getVideoJob(tenantId, id);
      if (source.version !== next.version) return;
      const claim = await this.repo.updateOptimistic({
        tenantId,
        id,
        expectedVersion: source.version,
        status: 'RENDERING',
        payload: source.payload,
        degradedFallback: false,
        latencyMs: 0,
      });
      const key = objectKey(tenantId, id, claim.version);
      let uploaded = false;
      try {
        const scenes = await this.prisma.postisCoreF03VideoAsset.findMany({
          where: { tenant_id: tenantId, job_id: id, deleted_at: null },
          orderBy: { scene_index: 'asc' },
        });
        if (
          !scenes.length ||
          scenes.length !== claim.payload.assetIds.length ||
          scenes.some((scene, i) => scene.id !== claim.payload.assetIds[i])
        )
          throw new Error('Missing scene');
        const video = await renderVideo(
          claim.payload.aspectRatio,
          scenes.map((s) => ({
            caption: s.caption,
            durationSec: s.duration_sec,
          })),
          key
        );
        if ((await this.repo.getById(tenantId, id))?.version !== claim.version)
          return;
        await this.storage.put(key, video);
        uploaded = true;
        await this.repo.updateOptimistic({
          tenantId,
          id,
          expectedVersion: claim.version,
          status: 'READY',
          payload: { ...claim.payload, outputKey: key },
          degradedFallback: false,
          latencyMs: 0,
        });
      } catch {
        if (uploaded) await this.storage.remove(key);
        if ((await this.repo.getById(tenantId, id))?.version === claim.version)
          await this.repo.updateOptimistic({
            tenantId,
            id,
            expectedVersion: claim.version,
            status: 'FAILED',
            payload: claim.payload,
            degradedFallback: false,
            latencyMs: 0,
          });
      }
    } finally {
      this.busy = false;
    }
  }
  async download(tenantId: string, id: string) {
    const row = await this.getVideoJob(tenantId, id);
    if (row.status !== 'READY' || !row.payload.outputKey || !this.storage)
      throw new ProdDomainError(409, 'NOT_READY', 'Video is unavailable');
    return { url: await this.storage.url(row.payload.outputKey) };
  }
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly runtime?: PostisRuntime
  ) {
    this.db = prisma as unknown as Batch1PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<ShortFormVideoJobPayload>(
      'R12-F03',
      'com.meridian.r12.r09_r17_automated_short_form_video_gen.v1',
      () => this.db.postisCoreF03ShortFormVideoJob,
      () => this.db.postisTenantQuotaLedger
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
    const started = performance.now();

    let totalDurationSec = 0;
    for (const scene of input.scenes) {
      totalDurationSec += scene.durationSec;
    }

    const measuredLatencyMs = Math.max(
      1,
      Math.round(performance.now() - started)
    );
    if (input.scenes.length > 120 || totalDurationSec > 600)
      throw new ProdDomainError(
        422,
        'VIDEO_LIMIT',
        'Maximum 120 scenes and 600 seconds'
      );
    const provisionalAssetIds = input.scenes.map(() => randomUUID());

    const result = await this.repo.createIdempotent({
      tenantId,
      idempotencyKey: createHash('sha256')
        .update(JSON.stringify([actorId, input.idempotencyKey.trim()]))
        .digest('hex'),
      status: 'QUEUED',
      payload: {
        title: input.title.trim(),
        aspectRatio: input.aspectRatio,
        durationSec: totalDurationSec,
        lamportClock: 1,
        assetIds: provisionalAssetIds,
        renderProfile: process.env.POSTIS_GPU_RENDER_URL
          ? 'R09_R17_GPU'
          : 'LOCAL_FFMPEG_FALLBACK',
        createdByActorId: actorId,
      },
      degradedFallback: false,
      latencyMs: measuredLatencyMs,
      quotaCost: Math.ceil(totalDurationSec / 10),
      createChildren: async (tx, id) => {
        for (let idx = 0; idx < input.scenes.length; idx++) {
          const scene = input.scenes[idx];
          await tx.postisCoreF03VideoAsset.create({
            data: {
              id: provisionalAssetIds[idx],
              tenant_id: tenantId,
              job_id: id,
              scene_index: idx,
              caption: scene.caption.trim(),
              duration_sec: scene.durationSec,
            },
          });
        }
      },
    });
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

  public async updateVideoJob(
    tenantId: string,
    id: string,
    input: UpdateVideoJobInput
  ): Promise<ProdEntityRecord<ShortFormVideoJobPayload>> {
    const started = performance.now();
    if (input.status && input.status !== 'QUEUED')
      throw new ProdDomainError(
        403,
        'WORKER_ONLY',
        'Render status is managed by the worker'
      );
    const existing = await this.getVideoJob(tenantId, id);
    if (existing.status === 'READY' || existing.status === 'RENDERING')
      throw new ProdDomainError(
        409,
        'RENDER_LOCKED',
        'Cannot change active or completed renders'
      );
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
      degradedFallback: false,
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
    const existing = await this.getVideoJob(tenantId, id);
    let cascadedAssetsDeleted = 0;
    const result = await this.repo.deleteEntity(tenantId, id, async (tx) => {
      cascadedAssetsDeleted = (
        await tx.postisCoreF03VideoAsset.deleteMany({
          where: { tenant_id: tenantId, job_id: id },
        })
      ).count;
    });
    if (existing.payload.outputKey)
      await this.storage?.remove(existing.payload.outputKey);
    return { ...result, cascadedAssetsDeleted };
  }

  public getQuotaConsumed(tenantId: string): Promise<number> {
    return this.repo.getQuotaConsumed(tenantId);
  }
}
