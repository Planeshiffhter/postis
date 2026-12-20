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
import { Batch7PrismaClientLike } from './r12_f31_sovereign_deploy.service';

export interface MobileSyncCursorPayload {
  contractVersion: 'internal.core.v1';
  ownerId: 'R12';
  deviceId: string;
  storageEngine: 'indexeddb' | 'opfs';
  syncCursor: number;
  queuedMutationsCount: number;
  lighthousePwaScore: number;
  meetsLighthouseSla: boolean;
  vapidEndpointSha256: string;
  createdByActorId: string;
}

export interface CreateMobileSyncCursorInput {
  idempotencyKey: string;
  deviceId: string;
  storageEngine: 'indexeddb' | 'opfs';
  syncCursor: number;
  queuedMutationsCount: number;
  lighthousePwaScore: number;
  pushSubscriptionEndpoint: string;
}

export interface UpdateMobileSyncCursorInput {
  expectedVersion: number;
  status: 'SYNCED' | 'OFFLINE_QUEUE_ONLY' | 'PROMOTED';
  incomingCursor?: number;
  queuedMutationsCount?: number;
}

@Injectable()
export class R12F34PwaSyncService {
  private readonly repo: PostisPrismaEntityRepository<MobileSyncCursorPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch7PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<MobileSyncCursorPayload>(
      'R12-F34',
      'com.meridian.r12.offline_first_responsive_pwa_push_alerts.v1',
      () => db.postisMobileSyncCursorsF34,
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

  public async createCursor(
    tenantId: string,
    actorId: string,
    input: CreateMobileSyncCursorInput
  ): Promise<ProdEntityRecord<MobileSyncCursorPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    if (this.circuitBreaker.isOpen(tenantId)) {
      throw new ProdDomainError(
        503,
        'CIRCUIT_BREAKER_OPEN',
        'Circuit breaker is open for tenant'
      );
    }

    if (!input.pushSubscriptionEndpoint.startsWith('https://')) {
      throw new ProdDomainError(
        400,
        'INSECURE_PUSH_ENDPOINT',
        'Web Push subscription endpoint must use https://'
      );
    }

    const degraded = this.degradedTenants.has(tenantId);
    const vapidEndpointSha256 = createHash('sha256')
      .update(`${tenantId}|${input.deviceId}|${input.pushSubscriptionEndpoint}`)
      .digest('hex');

    const payload: MobileSyncCursorPayload = {
      contractVersion: 'internal.core.v1',
      ownerId: 'R12',
      deviceId: input.deviceId,
      storageEngine: input.storageEngine,
      syncCursor: input.syncCursor,
      queuedMutationsCount: input.queuedMutationsCount,
      lighthousePwaScore: input.lighthousePwaScore,
      meetsLighthouseSla: input.lighthousePwaScore >= 95,
      vapidEndpointSha256,
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: degraded ? 'OFFLINE_QUEUE_ONLY' : 'SYNCED',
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

  public async listCursors(
    tenantId: string
  ): Promise<ProdEntityRecord<MobileSyncCursorPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getCursor(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<MobileSyncCursorPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'PWA_CURSOR_NOT_FOUND',
        `PWA sync cursor "${id}" not found`
      );
    }
    if (
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F34',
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

  public async updateCursor(
    tenantId: string,
    id: string,
    input: UpdateMobileSyncCursorInput
  ): Promise<ProdEntityRecord<MobileSyncCursorPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.getCursor(tenantId, id);

    if (input.status === 'PROMOTED' && !existing.payload.meetsLighthouseSla) {
      throw new ProdDomainError(
        400,
        'LIGHTHOUSE_PWA_SLA_BREACHED',
        'Cannot promote PWA build with Lighthouse score below 95'
      );
    }

    if (
      input.incomingCursor !== undefined &&
      input.incomingCursor < existing.payload.syncCursor
    ) {
      throw new ProdDomainError(
        409,
        'NON_MONOTONIC_SYNC_CURSOR',
        `Incoming cursor ${input.incomingCursor} regresses behind ${existing.payload.syncCursor}`
      );
    }

    const updatedPayload: MobileSyncCursorPayload = {
      ...existing.payload,
      syncCursor: input.incomingCursor ?? existing.payload.syncCursor,
      queuedMutationsCount:
        input.queuedMutationsCount ?? existing.payload.queuedMutationsCount,
    };

    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: updatedPayload,
      degradedFallback: input.status === 'OFFLINE_QUEUE_ONLY',
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
    });
  }

  public async deleteCursor(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamProgress(tenantId: string, id: string): Promise<string> {
    const rec = await this.getCursor(tenantId, id);
    return formatSseEvent('pwa.sync.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      deviceId: rec.payload.deviceId,
      syncCursor: rec.payload.syncCursor,
      status: rec.status,
      version: rec.version,
      cloudEventType:
        'com.meridian.r12.offline_first_responsive_pwa_push_alerts.v1',
      checksum: rec.auditChecksum,
    });
  }
}
