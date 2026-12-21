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

export type SovereignRegionPod = 'EU' | 'US' | 'IN';
export type SovereignPodStatus =
  | 'REGION_PINNED'
  | 'EDGE_READ_PROXY_ACTIVE'
  | 'MIGRATION_LOCKED'
  | 'DECOMMISSIONED';

export interface SovereignPodPayload {
  contractVersion: 'internal.core.v1';
  ownerId: 'R12';
  regionPod: SovereignRegionPod;
  targetWriteRegion: SovereignRegionPod;
  complianceRegime: 'GDPR' | 'DPDP_INDIA' | 'US_SOC2';
  pgShardId: string;
  r2BucketRegion: string;
  edgeReadProxyEnabled: boolean;
  zeroCrossBorderPiiVerified: true;
  podConfigSha256: string;
  createdByActorId: string;
  cloudEventId: string;
}

export interface CreateSovereignPodInput {
  idempotencyKey: string;
  regionPod: SovereignRegionPod;
  targetWriteRegion: SovereignRegionPod;
  complianceRegime: 'GDPR' | 'DPDP_INDIA' | 'US_SOC2';
  edgeReadProxyEnabled?: boolean;
}

export interface UpdateSovereignPodInput {
  expectedVersion: number;
  status: SovereignPodStatus;
}

@Injectable()
export class R12F74SovereignPodsService {
  private readonly repo: PostisPrismaEntityRepository<SovereignPodPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch15PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<SovereignPodPayload>(
      'R12-F74',
      'com.meridian.r12.sovereign_multi_region_pods.v1',
      () => db.postisSovereignPodsF74,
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

  public async provisionPodPin(
    tenantId: string,
    actorId: string,
    input: CreateSovereignPodInput
  ): Promise<{
    record: ProdEntityRecord<SovereignPodPayload>;
    deduplicated: boolean;
  }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const started = performance.now();

    if (input.targetWriteRegion !== input.regionPod) {
      throw new ProdDomainError(
        403,
        'CROSS_BORDER_PII_FORBIDDEN',
        `Cross-border PII write from ${input.targetWriteRegion} to pinned ${input.regionPod} pod is forbidden under ${input.complianceRegime}`
      );
    }

    const degraded = this.isTenantDegraded(tenantId);
    const edgeReadProxyEnabled = Boolean(input.edgeReadProxyEnabled);
    const status: SovereignPodStatus = edgeReadProxyEnabled
      ? 'EDGE_READ_PROXY_ACTIVE'
      : 'REGION_PINNED';

    const regionLower = input.regionPod.toLowerCase();
    const pgShardId = `pg-${regionLower}-shard-01`;
    const r2BucketRegion = `r2-${regionLower}-sovereign`;

    const podConfigSha256 = createHash('sha256')
      .update(`${tenantId}|${input.regionPod}|${input.complianceRegime}|${pgShardId}`)
      .digest('hex');

    const cloudEvent = buildCloudEvent({
      type: 'com.meridian.r12.sovereign_multi_region_pods.v1',
      source: `/tenants/${tenantId}/sovereign-pods`,
      subject: input.idempotencyKey,
      tenantId,
      data: {
        regionPod: input.regionPod,
        complianceRegime: input.complianceRegime,
        pgShardId,
        status,
      },
    });

    const payload: SovereignPodPayload = {
      contractVersion: 'internal.core.v1',
      ownerId: 'R12',
      regionPod: input.regionPod,
      targetWriteRegion: input.targetWriteRegion,
      complianceRegime: input.complianceRegime,
      pgShardId,
      r2BucketRegion,
      edgeReadProxyEnabled,
      zeroCrossBorderPiiVerified: true,
      podConfigSha256,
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

  public listPods(
    tenantId: string
  ): Promise<ProdEntityRecord<SovereignPodPayload>[]> {
    return this.repo.listByTenant(tenantId);
  }

  public getPod(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<SovereignPodPayload>> {
    return this.repo.getById(tenantId, id);
  }

  public async updatePod(
    tenantId: string,
    id: string,
    input: UpdateSovereignPodInput
  ): Promise<ProdEntityRecord<SovereignPodPayload>> {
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

  public deletePod(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamPod(tenantId: string, id: string): Promise<string> {
    const rec = await this.repo.getById(tenantId, id);
    return (
      formatSseEvent('sovereign_pod.pinned', {
        id: rec.id,
        status: rec.status,
        regionPod: rec.payload.regionPod,
        pgShardId: rec.payload.pgShardId,
      }) + formatSseEvent('done', { id: rec.id, checksum: rec.auditChecksum })
    );
  }
}
