import { createHash, createHmac } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { performance } from 'perf_hooks';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { getValidatedSigningSecret } from '@gitroom/nestjs-libraries/security/postis-env';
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

export interface Batch12PrismaClientLike {
  postisWormArchiveExportsF56: PrismaModelDelegate;
  postisInboxPriorityTriageF57: PrismaModelDelegate;
  postisAbCreativeLabF58: PrismaModelDelegate;
  postisCommunityRuleLintsF59: PrismaModelDelegate;
  postisCulturalAdaptationsF60: PrismaModelDelegate;
  postisTenantQuotaLedger: PrismaQuotaLedgerDelegate;
}

export interface WormArchiveExportPayload {
  contractVersion: 'internal.worm_archive.v1';
  ownerId: 'R12';
  crossRepoRefs: ['R35', 'R01'];
  regulation: 'SEC_17A4' | 'FINRA' | 'HIPAA';
  retentionYears: number;
  wormLocked: true;
  parquetRollupEnabled: boolean;
  manifestSha256: string;
  objectLockSignatureHex: string;
  createdByActorId: string;
}

export interface CreateWormArchiveInput {
  idempotencyKey: string;
  regulation: 'SEC_17A4' | 'FINRA' | 'HIPAA';
  retentionYears: number;
  recordBatchId: string;
  parquetRollupEnabled?: boolean;
}

export interface UpdateWormArchiveInput {
  expectedVersion: number;
  status: 'WORM_SEALED' | 'PARQUET_ROLLED_UP';
}

@Injectable()
export class R12F56WormArchiveService {
  private readonly repo: PostisPrismaEntityRepository<WormArchiveExportPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch12PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<WormArchiveExportPayload>(
      'R12-F56',
      'com.meridian.r12.immutable_finra_sec_archive_export.v1',
      () => db.postisWormArchiveExportsF56,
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

  public async createArchive(
    tenantId: string,
    actorId: string,
    input: CreateWormArchiveInput
  ): Promise<ProdEntityRecord<WormArchiveExportPayload>> {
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
        'WORM_ARCHIVE_DEGRADED_FAIL_CLOSED',
        'Immutable FINRA/SEC WORM archive export fails closed while degraded'
      );
    }

    if (input.retentionYears < 3) {
      throw new ProdDomainError(
        400,
        'RETENTION_BELOW_REGULATORY_MIN',
        `WORM retention ${input.retentionYears}y is below the 3-year SEC/FINRA minimum`
      );
    }

    const manifestSha256 = createHash('sha256')
      .update(
        `${tenantId}|${input.regulation}|${input.recordBatchId}|${input.retentionYears}`
      )
      .digest('hex');
    const objectLockSignatureHex = createHmac(
      'sha256',
      getValidatedSigningSecret()
    )
      .update(`worm:${tenantId}:${manifestSha256}`)
      .digest('hex');

    const latencyMs = Math.max(1, Math.round(performance.now() - start));
    const payload: WormArchiveExportPayload = {
      contractVersion: 'internal.worm_archive.v1',
      ownerId: 'R12',
      crossRepoRefs: ['R35', 'R01'],
      regulation: input.regulation,
      retentionYears: input.retentionYears,
      wormLocked: true,
      parquetRollupEnabled: input.parquetRollupEnabled ?? true,
      manifestSha256,
      objectLockSignatureHex,
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: 'WORM_SEALED',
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

  public async listArchives(
    tenantId: string
  ): Promise<ProdEntityRecord<WormArchiveExportPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getArchive(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<WormArchiveExportPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'WORM_ARCHIVE_NOT_FOUND',
        `WORM archive "${id}" not found`
      );
    }
    if (
      rec.version === 1 &&
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F56',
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

  public async updateArchive(
    tenantId: string,
    id: string,
    input: UpdateWormArchiveInput
  ): Promise<ProdEntityRecord<WormArchiveExportPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.getArchive(tenantId, id);
    if (
      existing.status === 'PARQUET_ROLLED_UP' &&
      input.status !== 'PARQUET_ROLLED_UP'
    ) {
      throw new ProdDomainError(
        409,
        'WORM_ARCHIVE_IMMUTABLE',
        'Cannot downgrade a WORM-sealed archive after Parquet rollup'
      );
    }
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: existing.payload,
      degradedFallback: false,
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
    });
  }

  public async deleteArchive(
    tenantId: string,
    id: string
  ): Promise<{ deleted: true; id: string }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.getArchive(tenantId, id);
    if (existing.payload.wormLocked) {
      throw new ProdDomainError(
        409,
        'WORM_ARCHIVE_IMMUTABLE',
        'Cannot delete a SEC 17a-4 / FINRA WORM-locked archive record'
      );
    }
    await this.repo.deleteEntity(tenantId, id);
    return { deleted: true, id };
  }

  public async streamArchive(tenantId: string, id: string): Promise<string> {
    const rec = await this.getArchive(tenantId, id);
    return formatSseEvent('worm.archive.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      status: rec.status,
      regulation: rec.payload.regulation,
      wormLocked: rec.payload.wormLocked,
      manifestSha256: rec.payload.manifestSha256,
      version: rec.version,
    });
  }
}
