import { Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import { performance } from 'perf_hooks';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import {
  formatSseEvent,
  PostisPrismaEntityRepository,
  ProdDomainError,
  ProdEntityRecord,
  TenantCircuitBreaker,
  TenantRateLimiter,
  verifyAuditHmac,
} from '../batch1/batch1.repository';
import { Batch4PrismaClientLike } from './r12_f16_sdk_grants.service';

export interface StoragePartitionPayload {
  contractVersion: 'internal.core.v1';
  ownerId: 'R12';
  tableName: string;
  timeRangeBucket: string;
  partitionCount: number;
  tenantHashBucket: number;
  partitionName: string;
  retentionDays: number;
  complianceTier: 'STANDARD' | 'SOC2' | 'FINRA';
  objectStoreUri: string;
  backupChecksumSha256: string;
  estimatedRowCount: number;
  withinReadSla: boolean;
  createdByActorId: string;
}

export interface CreateStoragePartitionInput {
  idempotencyKey: string;
  tableName: string;
  timeRangeBucket: string;
  partitionCount: number;
  retentionDays: number;
  complianceTier: 'STANDARD' | 'SOC2' | 'FINRA';
  objectStoreUri: string;
  estimatedRowCount: number;
}

export interface UpdateStoragePartitionInput {
  expectedVersion: number;
  status: 'PROVISIONED' | 'BACKED_UP' | 'ARCHIVED';
  retentionDays?: number;
}

export function computeTenantHashBucket(
  tenantId: string,
  partitionCount: number
): number {
  const digest = createHash('sha256').update(tenantId).digest();
  return digest.readUInt32BE(0) % Math.max(1, partitionCount);
}

@Injectable()
export class R12F17StoragePartitionService {
  private readonly repo: PostisPrismaEntityRepository<StoragePartitionPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch4PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<StoragePartitionPayload>(
      'R12-F17',
      'com.meridian.r12.postgres_object_store_partitioning_backup.v1',
      () => db.postisStoragePartitionCatalogF17,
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

  public async provisionPartition(
    tenantId: string,
    actorId: string,
    input: CreateStoragePartitionInput
  ): Promise<ProdEntityRecord<StoragePartitionPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const startedAt = performance.now();

    const minRetention =
      input.complianceTier === 'FINRA'
        ? 2555
        : input.complianceTier === 'SOC2'
        ? 365
        : 7;
    if (input.retentionDays < minRetention) {
      throw new ProdDomainError(
        400,
        'RETENTION_POLICY_VIOLATION',
        `Compliance tier ${input.complianceTier} requires at least ${minRetention} retention days`
      );
    }

    const tenantHashBucket = computeTenantHashBucket(
      tenantId,
      input.partitionCount
    );
    const partitionName = `${
      input.tableName
    }_p${tenantHashBucket}_${input.timeRangeBucket.replace(
      /[^0-9a-zA-Z]/g,
      '_'
    )}`;
    const backupChecksumSha256 = createHash('sha256')
      .update(`${tenantId}:${partitionName}:${input.objectStoreUri}`)
      .digest('hex');
    const elapsedMs = Math.max(0, Math.round(performance.now() - startedAt));

    const payload: StoragePartitionPayload = {
      contractVersion: 'internal.core.v1',
      ownerId: 'R12',
      tableName: input.tableName,
      timeRangeBucket: input.timeRangeBucket,
      partitionCount: input.partitionCount,
      tenantHashBucket,
      partitionName,
      retentionDays: input.retentionDays,
      complianceTier: input.complianceTier,
      objectStoreUri: input.objectStoreUri,
      backupChecksumSha256,
      estimatedRowCount: input.estimatedRowCount,
      withinReadSla: elapsedMs < 90,
      createdByActorId: actorId,
    };

    const res = await this.repo.createIdempotent({
      tenantId,
      idempotencyKey: input.idempotencyKey,
      status: 'PROVISIONED',
      payload,
      degradedFallback: this.isTenantDegraded(tenantId),
      latencyMs: elapsedMs,
      quotaCost: 1,
    });
    return res.record;
  }

  public async listPartitions(
    tenantId: string
  ): Promise<ProdEntityRecord<StoragePartitionPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getPartition(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<StoragePartitionPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'STORAGE_PARTITION_NOT_FOUND',
        `Storage partition "${id}" not found`
      );
    }
    return rec;
  }

  public async updatePartition(
    tenantId: string,
    id: string,
    input: UpdateStoragePartitionInput
  ): Promise<ProdEntityRecord<StoragePartitionPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const startedAt = performance.now();
    const existing = await this.getPartition(tenantId, id);
    if (
      existing.version === 1 &&
      !verifyAuditHmac(
        existing.auditChecksum,
        'R12-F17',
        existing.tenantId,
        existing.id,
        existing.version,
        existing.status,
        existing.payload,
        'GENESIS'
      )
    ) {
      throw new ProdDomainError(
        409,
        'AUDIT_HMAC_MISMATCH',
        'Audit checksum verification failed'
      );
    }

    const nextPayload: StoragePartitionPayload = {
      ...existing.payload,
      retentionDays: input.retentionDays ?? existing.payload.retentionDays,
    };

    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: nextPayload,
      degradedFallback: this.isTenantDegraded(tenantId),
      latencyMs: Math.max(0, Math.round(performance.now() - startedAt)),
    });
  }

  public async deletePartition(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamProgress(tenantId: string, id: string): Promise<string> {
    const rec = await this.getPartition(tenantId, id);
    return formatSseEvent('storage.partition.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      partitionName: rec.payload.partitionName,
      status: rec.status,
      version: rec.version,
      cloudEventType:
        'com.meridian.r12.postgres_object_store_partitioning_backup.v1',
      checksum: rec.auditChecksum,
    });
  }
}
