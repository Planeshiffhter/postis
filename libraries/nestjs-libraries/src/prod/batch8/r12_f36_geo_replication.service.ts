import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { performance } from 'perf_hooks';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import {
  formatSseEvent,
  PostisPrismaEntityRepository,
  PrismaModelDelegate,
  PrismaQuotaLedgerDelegate,
  ProdDomainError,
  ProdEntityRecord,
  TenantCircuitBreaker,
  TenantRateLimiter,
  verifyAuditHmac,
} from '../batch1/batch1.repository';

export interface Batch8PrismaClientLike {
  postisRegionalShardDirectoryF36: PrismaModelDelegate;
  postisEcosystemFederationLinksF37: PrismaModelDelegate;
  postisWebWorkspaceSessionsF38: PrismaModelDelegate;
  postisDesktopSyncStateF39: PrismaModelDelegate;
  postisPlatformIntegrationBindingsF40: PrismaModelDelegate;
  postisTenantQuotaLedger: PrismaQuotaLedgerDelegate;
}

export interface RegionalShardPayload {
  contractVersion: 'internal.core.v1';
  ownerId: 'R12';
  homeRegion: string;
  replicaRegions: string[];
  edgeToRegionTtfbMs: number;
  withinTtfbSla: boolean;
  routingTableSha256: string;
  createdByActorId: string;
}

export interface CreateRegionalShardInput {
  idempotencyKey: string;
  homeRegion: string;
  replicaRegions: string[];
  edgeToRegionTtfbMs: number;
}

export interface UpdateRegionalShardInput {
  expectedVersion: number;
  status: 'ROUTED' | 'DEGRADED_SINGLE_REGION' | 'PROMOTED';
  replicaRegions?: string[];
}

const VALID_REGIONS = new Set([
  'us-east-1',
  'us-west-2',
  'eu-central-1',
  'eu-west-1',
  'ap-south-1',
  'ap-southeast-1',
]);

@Injectable()
export class R12F36GeoReplicationService {
  private readonly repo: PostisPrismaEntityRepository<RegionalShardPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch8PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<RegionalShardPayload>(
      'R12-F36',
      'com.meridian.r12.active_active_multi_region_geo_replication.v1',
      () => db.postisRegionalShardDirectoryF36,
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

  public async createShard(
    tenantId: string,
    actorId: string,
    input: CreateRegionalShardInput
  ): Promise<ProdEntityRecord<RegionalShardPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    if (this.circuitBreaker.isOpen(tenantId)) {
      throw new ProdDomainError(
        503,
        'CIRCUIT_BREAKER_OPEN',
        'Circuit breaker is open for tenant'
      );
    }

    if (!VALID_REGIONS.has(input.homeRegion)) {
      throw new ProdDomainError(
        400,
        'INVALID_HOME_REGION',
        `Region "${input.homeRegion}" is not a supported sovereign shard region`
      );
    }
    for (const r of input.replicaRegions) {
      if (!VALID_REGIONS.has(r)) {
        throw new ProdDomainError(
          400,
          'INVALID_REPLICA_REGION',
          `Replica region "${r}" is not supported`
        );
      }
    }

    const degraded = this.degradedTenants.has(tenantId);
    const effectiveReplicas = degraded ? [] : input.replicaRegions;
    const routingTableSha256 = createHash('sha256')
      .update(
        `${tenantId}|${input.homeRegion}|${JSON.stringify(
          effectiveReplicas.slice().sort()
        )}`
      )
      .digest('hex');

    const payload: RegionalShardPayload = {
      contractVersion: 'internal.core.v1',
      ownerId: 'R12',
      homeRegion: input.homeRegion,
      replicaRegions: effectiveReplicas,
      edgeToRegionTtfbMs: input.edgeToRegionTtfbMs,
      withinTtfbSla: input.edgeToRegionTtfbMs < 80,
      routingTableSha256,
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: degraded ? 'DEGRADED_SINGLE_REGION' : 'ROUTED',
        payload,
        degradedFallback: degraded,
        latencyMs: Math.max(1, Math.round(performance.now() - start)),
      });
      return res.record;
    } catch (err) {
      this.circuitBreaker.recordFailure(tenantId);
      throw err;
    }
  }

  public async listShards(
    tenantId: string
  ): Promise<ProdEntityRecord<RegionalShardPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getShard(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<RegionalShardPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'REGIONAL_SHARD_NOT_FOUND',
        `Regional shard "${id}" not found`
      );
    }
    if (
      rec.version === 1 &&
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F36',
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

  public async updateShard(
    tenantId: string,
    id: string,
    input: UpdateRegionalShardInput
  ): Promise<ProdEntityRecord<RegionalShardPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.getShard(tenantId, id);
    if (input.status === 'PROMOTED' && !existing.payload.withinTtfbSla) {
      throw new ProdDomainError(
        400,
        'TTFB_SLA_BREACHED',
        'Cannot promote multi-region shard exceeding 80ms edge-to-region TTFB SLA'
      );
    }
    const updatedPayload: RegionalShardPayload = {
      ...existing.payload,
      replicaRegions: input.replicaRegions ?? existing.payload.replicaRegions,
    };
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: updatedPayload,
      degradedFallback: input.status === 'DEGRADED_SINGLE_REGION',
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
    });
  }

  public async deleteShard(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamProgress(tenantId: string, id: string): Promise<string> {
    const rec = await this.getShard(tenantId, id);
    return formatSseEvent('geo.replication.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      homeRegion: rec.payload.homeRegion,
      withinTtfbSla: rec.payload.withinTtfbSla,
      status: rec.status,
      version: rec.version,
      cloudEventType:
        'com.meridian.r12.active_active_multi_region_geo_replication.v1',
      checksum: rec.auditChecksum,
    });
  }
}
