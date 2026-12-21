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
  verifyAuditHmac,
} from '../batch1/batch1.repository';
import { Batch13PrismaClientLike } from './r12_f61_crisis_kill_switch.service';

export interface BulkPostSyncPayload {
  contractVersion: 'internal.bulk_post_sync.v1';
  ownerId: 'R12';
  crossRepoRefs: ['R03', 'R38'];
  sourceType: 'CSV' | 'NOTION' | 'AIRTABLE';
  rowCount: number;
  maxBatchRows: 1000;
  atomicAllOrNothing: boolean;
  rowErrors: Array<{ rowIndex: number; reason: string }>;
  withinTenSecSla: boolean;
  createdByActorId: string;
}

export interface CreateBulkPostSyncInput {
  idempotencyKey: string;
  sourceType: 'CSV' | 'NOTION' | 'AIRTABLE';
  rowCount: number;
  mediaUrls: string[];
  atomicAllOrNothing?: boolean;
}

export interface UpdateBulkPostSyncInput {
  expectedVersion: number;
  status: 'SYNCED' | 'FAILED_PREFLIGHT' | 'ROLLED_BACK';
}

@Injectable()
export class R12F65BulkPostSyncService {
  private readonly repo: PostisPrismaEntityRepository<BulkPostSyncPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch13PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<BulkPostSyncPayload>(
      'R12-F65',
      'com.meridian.r12.bulk_csv_notion_airtable_1k_post_sync.v1',
      () => db.postisBulkPostSyncF65,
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

  public async createSync(
    tenantId: string,
    actorId: string,
    input: CreateBulkPostSyncInput
  ): Promise<ProdEntityRecord<BulkPostSyncPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    if (this.circuitBreaker.isOpen(tenantId)) {
      throw new ProdDomainError(
        503,
        'CIRCUIT_BREAKER_OPEN',
        'Circuit breaker is open for tenant'
      );
    }

    if (input.rowCount > 1000) {
      throw new ProdDomainError(
        400,
        'BATCH_LIMIT_EXCEEDED',
        `Bulk sync supports at most 1000 rows per batch; received ${input.rowCount}`
      );
    }

    const atomicAllOrNothing = input.atomicAllOrNothing ?? true;
    const rowErrors: Array<{ rowIndex: number; reason: string }> = [];
    input.mediaUrls.forEach((url, idx) => {
      if (!url.startsWith('https://')) {
        rowErrors.push({
          rowIndex: idx + 1,
          reason: `Pre-flight media URL must use https:// (got "${url}")`,
        });
      }
    });

    if (rowErrors.length > 0 && atomicAllOrNothing) {
      throw new ProdDomainError(
        400,
        'PREFLIGHT_MEDIA_URL_FAILED',
        `Atomic pre-flight failed on ${rowErrors.length} media URL(s); 0 rows committed`
      );
    }

    const latencyMs = Math.max(1, Math.round(performance.now() - start));
    const payload: BulkPostSyncPayload = {
      contractVersion: 'internal.bulk_post_sync.v1',
      ownerId: 'R12',
      crossRepoRefs: ['R03', 'R38'],
      sourceType: input.sourceType,
      rowCount: input.rowCount,
      maxBatchRows: 1000,
      atomicAllOrNothing,
      rowErrors,
      withinTenSecSla: latencyMs < 10_000,
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: rowErrors.length > 0 ? 'FAILED_PREFLIGHT' : 'SYNCED',
        payload,
        degradedFallback:
          this.degradedTenants.has(tenantId) || rowErrors.length > 0,
        latencyMs,
      });
      return res.record;
    } catch (err) {
      this.circuitBreaker.recordFailure(tenantId);
      throw err;
    }
  }

  public async listSyncs(
    tenantId: string
  ): Promise<ProdEntityRecord<BulkPostSyncPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getSync(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<BulkPostSyncPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'BULK_SYNC_NOT_FOUND',
        `Bulk post sync "${id}" not found`
      );
    }
    if (
      rec.version === 1 &&
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F65',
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

  public async updateSync(
    tenantId: string,
    id: string,
    input: UpdateBulkPostSyncInput
  ): Promise<ProdEntityRecord<BulkPostSyncPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.getSync(tenantId, id);
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: existing.payload,
      degradedFallback: existing.degradedFallback,
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
    });
  }

  public async deleteSync(
    tenantId: string,
    id: string
  ): Promise<{ deleted: true; id: string }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    await this.repo.deleteEntity(tenantId, id);
    return { deleted: true, id };
  }

  public async streamSync(tenantId: string, id: string): Promise<string> {
    const rec = await this.getSync(tenantId, id);
    return formatSseEvent('bulk.sync.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      status: rec.status,
      rowCount: rec.payload.rowCount,
      rowErrorCount: rec.payload.rowErrors.length,
      version: rec.version,
    });
  }
}
