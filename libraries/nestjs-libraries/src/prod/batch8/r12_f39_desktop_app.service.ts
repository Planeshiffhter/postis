import { createHash } from 'node:crypto';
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
import { Batch8PrismaClientLike } from './r12_f36_geo_replication.service';

export interface DesktopSyncStatePayload {
  contractVersion: 'contracts.desktop.shell.v1';
  ownerId: 'COL-22';
  deviceId: string;
  platform: 'windows' | 'macos' | 'linux';
  lastSeq: number;
  pendingOpsCount: number;
  coldLaunchMs: number;
  idleRamMb: number;
  meetsDesktopSla: boolean;
  airGappedMode: boolean;
  keychainStoreSha256: string;
  createdByActorId: string;
}

export interface CreateDesktopSyncStateInput {
  idempotencyKey: string;
  deviceId: string;
  platform: 'windows' | 'macos' | 'linux';
  lastSeq: number;
  pendingOpsCount: number;
  coldLaunchMs: number;
  idleRamMb: number;
  airGappedMode: boolean;
}

export interface UpdateDesktopSyncStateInput {
  expectedVersion: number;
  status: 'SYNCED' | 'OFFLINE_LOCAL_ONLY' | 'RECONCILED';
  incomingSeq?: number;
  pendingOpsCount?: number;
}

@Injectable()
export class R12F39DesktopAppService {
  private readonly repo: PostisPrismaEntityRepository<DesktopSyncStatePayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch8PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<DesktopSyncStatePayload>(
      'R12-F39',
      'com.meridian.r12.standalone_desktop_application.v1',
      () => db.postisDesktopSyncStateF39,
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

  public async createSyncState(
    tenantId: string,
    actorId: string,
    input: CreateDesktopSyncStateInput
  ): Promise<ProdEntityRecord<DesktopSyncStatePayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    if (this.circuitBreaker.isOpen(tenantId)) {
      throw new ProdDomainError(
        503,
        'CIRCUIT_BREAKER_OPEN',
        'Circuit breaker is open for tenant'
      );
    }

    if (input.coldLaunchMs > 1500 || input.idleRamMb > 180) {
      throw new ProdDomainError(
        400,
        'DESKTOP_PERFORMANCE_SLA_BREACHED',
        'Desktop app must satisfy cold launch <= 1500ms and idle RAM <= 180MB'
      );
    }

    const degraded = this.degradedTenants.has(tenantId) || input.airGappedMode;
    const keychainStoreSha256 = createHash('sha256')
      .update(`${tenantId}|${input.deviceId}|${input.platform}|sqlcipher-v4`)
      .digest('hex');

    const payload: DesktopSyncStatePayload = {
      contractVersion: 'contracts.desktop.shell.v1',
      ownerId: 'COL-22',
      deviceId: input.deviceId,
      platform: input.platform,
      lastSeq: input.lastSeq,
      pendingOpsCount: input.pendingOpsCount,
      coldLaunchMs: input.coldLaunchMs,
      idleRamMb: input.idleRamMb,
      meetsDesktopSla: input.coldLaunchMs <= 1500 && input.idleRamMb <= 180,
      airGappedMode: input.airGappedMode,
      keychainStoreSha256,
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: degraded ? 'OFFLINE_LOCAL_ONLY' : 'SYNCED',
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

  public async listSyncStates(
    tenantId: string
  ): Promise<ProdEntityRecord<DesktopSyncStatePayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getSyncState(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<DesktopSyncStatePayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'DESKTOP_SYNC_NOT_FOUND',
        `Desktop sync state "${id}" not found`
      );
    }
    if (
      rec.version === 1 &&
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F39',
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

  public async updateSyncState(
    tenantId: string,
    id: string,
    input: UpdateDesktopSyncStateInput
  ): Promise<ProdEntityRecord<DesktopSyncStatePayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.getSyncState(tenantId, id);
    if (
      input.incomingSeq !== undefined &&
      input.incomingSeq < existing.payload.lastSeq
    ) {
      throw new ProdDomainError(
        409,
        'NON_MONOTONIC_DESKTOP_SEQ',
        `Incoming delta seq ${input.incomingSeq} regresses behind ${existing.payload.lastSeq}`
      );
    }
    const updatedPayload: DesktopSyncStatePayload = {
      ...existing.payload,
      lastSeq: input.incomingSeq ?? existing.payload.lastSeq,
      pendingOpsCount:
        input.pendingOpsCount ?? existing.payload.pendingOpsCount,
    };
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: updatedPayload,
      degradedFallback: input.status === 'OFFLINE_LOCAL_ONLY',
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
    });
  }

  public async deleteSyncState(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamProgress(tenantId: string, id: string): Promise<string> {
    const rec = await this.getSyncState(tenantId, id);
    return formatSseEvent('desktop.sync.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      deviceId: rec.payload.deviceId,
      lastSeq: rec.payload.lastSeq,
      status: rec.status,
      version: rec.version,
      cloudEventType: 'com.meridian.r12.standalone_desktop_application.v1',
      checksum: rec.auditChecksum,
    });
  }
}
