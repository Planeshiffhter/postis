import { Injectable } from '@nestjs/common';
import { performance } from 'perf_hooks';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import {
  formatSseEvent,
  PostisPrismaEntityRepository,
  ProdDomainError,
  ProdEntityRecord,
  TenantCircuitBreaker,
  TenantRateLimiter,
} from '../batch1/batch1.repository';
import { Batch2PrismaClientLike } from './r12_f06_brand_voice_approval.service';

export interface CompetitorSignal {
  handle: string;
  postsLast7d: number;
  avgEngagementRate: number;
}

export interface CompetitorRadarPayload {
  radarName: string;
  abiVersion: string;
  maxMemoryMb: number;
  maxCpuMs: number;
  signals: CompetitorSignal[];
  topVelocityHandle: string;
  recommendedCadencePerWeek: number;
  createdByActorId: string;
}

export interface CreateCompetitorRadarInput {
  idempotencyKey: string;
  radarName: string;
  abiVersion?: string;
  maxMemoryMb?: number;
  maxCpuMs?: number;
  signals: CompetitorSignal[];
}

export interface UpdateCompetitorRadarInput {
  expectedVersion: number;
  status: 'ACTIVE' | 'PAUSED' | 'ARCHIVED';
}

const HARD_MEMORY_CEILING_MB = 512;
const HARD_CPU_CEILING_MS = 5000;

@Injectable()
export class R12F08CompetitorRadarService {
  private readonly repo: PostisPrismaEntityRepository<CompetitorRadarPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch2PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<CompetitorRadarPayload>(
      'R12-F08',
      'com.meridian.r12.competitor_trend_cadence_radar.v1',
      () => db.postisCoreF08CompetitorRadar,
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

  public async createRadar(
    tenantId: string,
    actorId: string,
    input: CreateCompetitorRadarInput
  ): Promise<{
    record: ProdEntityRecord<CompetitorRadarPayload>;
    deduplicated: boolean;
  }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const started = performance.now();

    const maxMemoryMb = input.maxMemoryMb ?? 128;
    const maxCpuMs = input.maxCpuMs ?? 1500;
    if (
      maxMemoryMb > HARD_MEMORY_CEILING_MB ||
      maxCpuMs > HARD_CPU_CEILING_MS
    ) {
      throw new ProdDomainError(
        400,
        'SANDBOX_QUOTA_EXCEEDED',
        `Sandbox isolate limits exceeded (max ${HARD_MEMORY_CEILING_MB}MB RAM, ${HARD_CPU_CEILING_MS}ms CPU)`
      );
    }

    const sorted = [...input.signals].sort(
      (a, b) =>
        b.postsLast7d * b.avgEngagementRate -
        a.postsLast7d * a.avgEngagementRate
    );
    const topVelocityHandle = sorted[0].handle;
    const avgPosts =
      input.signals.reduce((sum, s) => sum + s.postsLast7d, 0) /
      input.signals.length;
    const recommendedCadencePerWeek = Math.max(1, Math.ceil(avgPosts * 1.15));

    const degraded = this.isTenantDegraded(tenantId);
    const measuredLatencyMs = Math.max(
      1,
      Math.round(performance.now() - started)
    );

    return this.repo.createIdempotent({
      tenantId,
      idempotencyKey: input.idempotencyKey.trim(),
      status: degraded ? 'DEGRADED_SNAPSHOT' : 'ACTIVE',
      payload: {
        radarName: input.radarName.trim(),
        abiVersion: input.abiVersion?.trim() || 'v1.0',
        maxMemoryMb,
        maxCpuMs,
        signals: input.signals,
        topVelocityHandle,
        recommendedCadencePerWeek,
        createdByActorId: actorId,
      },
      degradedFallback: degraded,
      latencyMs: measuredLatencyMs,
      quotaCost: input.signals.length,
    });
  }

  public listRadars(
    tenantId: string
  ): Promise<ProdEntityRecord<CompetitorRadarPayload>[]> {
    return this.repo.listByTenant(tenantId);
  }

  public async getRadar(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<CompetitorRadarPayload>> {
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'RADAR_NOT_FOUND',
        `Competitor radar "${id}" not found`
      );
    }
    return rec;
  }

  public async streamProgress(tenantId: string, id: string): Promise<string> {
    const rec = await this.getRadar(tenantId, id);
    return (
      formatSseEvent('progress', {
        featureId: 'R12-F08',
        entityId: rec.id,
        topVelocityHandle: rec.payload.topVelocityHandle,
        recommendedCadencePerWeek: rec.payload.recommendedCadencePerWeek,
      }) +
      formatSseEvent('done', { entityId: rec.id, checksum: rec.auditChecksum })
    );
  }

  public async updateRadar(
    tenantId: string,
    id: string,
    input: UpdateCompetitorRadarInput
  ): Promise<ProdEntityRecord<CompetitorRadarPayload>> {
    const started = performance.now();
    const existing = await this.getRadar(tenantId, id);
    const measuredLatencyMs = Math.max(
      1,
      Math.round(performance.now() - started)
    );
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: existing.payload,
      degradedFallback: this.isTenantDegraded(tenantId),
      latencyMs: measuredLatencyMs,
    });
  }

  public deleteRadar(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    return this.repo.deleteEntity(tenantId, id);
  }
}
