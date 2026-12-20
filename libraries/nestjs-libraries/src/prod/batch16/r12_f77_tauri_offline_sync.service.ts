import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { performance } from 'node:perf_hooks';
import { PrismaService } from '../../database/prisma/prisma.service';
import {
  buildCloudEvent,
  encryptSensitiveText,
  formatSseEvent,
  PostisPrismaEntityRepository,
  ProdEntityRecord,
  TenantCircuitBreaker,
  TenantRateLimiter,
} from '../batch1/batch1.repository';
import { Batch16PrismaClientLike } from './r12_f76_best_time_ml.service';

export type TauriOfflineSyncStatus =
  | 'SYNCED_ONLINE'
  | 'QUEUED_OFFLINE_ENCRYPTED'
  | 'CONFLICT_CRDT_MERGED'
  | 'ARCHIVED';

export interface TauriOfflineSyncPayload {
  contractVersion: 'internal.core.v1';
  ownerId: 'R12';
  deviceId: string;
  draftTitle: string;
  encryptedDraftEnvelope: string;
  draftDigestSha256: string;
  lamportClock: number;
  remoteClock: number;
  crdtMerged: boolean;
  osTrayReady: boolean;
  createdByActorId: string;
  cloudEventId: string;
}

export interface CreateTauriOfflineSyncInput {
  idempotencyKey: string;
  deviceId: string;
  draftTitle: string;
  draftBody: string;
  lamportClock: number;
  remoteClock?: number;
  offlineMode?: boolean;
  osTrayReady?: boolean;
}

export interface UpdateTauriOfflineSyncInput {
  expectedVersion: number;
  status: TauriOfflineSyncStatus;
}

@Injectable()
export class R12F77TauriOfflineSyncService {
  private readonly repo: PostisPrismaEntityRepository<TauriOfflineSyncPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch16PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<TauriOfflineSyncPayload>(
      'R12-F77',
      'com.meridian.r12.tauri_desktop_offline_sync.v1',
      () => db.postisTauriOfflineSyncF77,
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

  public async syncOfflineDraft(
    tenantId: string,
    actorId: string,
    input: CreateTauriOfflineSyncInput
  ): Promise<{
    record: ProdEntityRecord<TauriOfflineSyncPayload>;
    deduplicated: boolean;
  }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const started = performance.now();

    const degraded = this.isTenantDegraded(tenantId);
    const remoteClock = input.remoteClock ?? 0;
    const hasConflict = remoteClock > input.lamportClock;
    const isOffline = Boolean(input.offlineMode || degraded);

    const status: TauriOfflineSyncStatus = hasConflict
      ? 'CONFLICT_CRDT_MERGED'
      : isOffline
        ? 'QUEUED_OFFLINE_ENCRYPTED'
        : 'SYNCED_ONLINE';

    const encryptedDraftEnvelope = encryptSensitiveText(input.draftBody);
    const draftDigestSha256 = createHash('sha256')
      .update(`${tenantId}|${input.deviceId}|${input.draftTitle}|${input.draftBody}`)
      .digest('hex');

    const cloudEvent = buildCloudEvent({
      type: 'com.meridian.r12.tauri_desktop_offline_sync.v1',
      source: `/tenants/${tenantId}/tauri-studio`,
      subject: input.idempotencyKey,
      tenantId,
      data: {
        deviceId: input.deviceId,
        status,
        crdtMerged: hasConflict,
      },
    });

    const payload: TauriOfflineSyncPayload = {
      contractVersion: 'internal.core.v1',
      ownerId: 'R12',
      deviceId: input.deviceId,
      draftTitle: input.draftTitle,
      encryptedDraftEnvelope,
      draftDigestSha256,
      lamportClock: input.lamportClock,
      remoteClock,
      crdtMerged: hasConflict,
      osTrayReady: input.osTrayReady ?? true,
      createdByActorId: actorId,
      cloudEventId: cloudEvent.id,
    };

    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    const res = await this.repo.createIdempotent({
      tenantId,
      idempotencyKey: input.idempotencyKey,
      status,
      payload,
      degradedFallback: isOffline,
      latencyMs,
      quotaCost: 1,
    });
    return { record: res.record, deduplicated: res.deduplicated };
  }

  public listDrafts(
    tenantId: string
  ): Promise<ProdEntityRecord<TauriOfflineSyncPayload>[]> {
    return this.repo.listByTenant(tenantId);
  }

  public getDraft(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<TauriOfflineSyncPayload>> {
    return this.repo.getById(tenantId, id);
  }

  public async updateDraft(
    tenantId: string,
    id: string,
    input: UpdateTauriOfflineSyncInput
  ): Promise<ProdEntityRecord<TauriOfflineSyncPayload>> {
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

  public deleteDraft(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamDraft(tenantId: string, id: string): Promise<string> {
    const rec = await this.repo.getById(tenantId, id);
    return (
      formatSseEvent('tauri_studio.sync', {
        id: rec.id,
        status: rec.status,
        crdtMerged: rec.payload.crdtMerged,
      }) + formatSseEvent('done', { id: rec.id, checksum: rec.auditChecksum })
    );
  }
}
