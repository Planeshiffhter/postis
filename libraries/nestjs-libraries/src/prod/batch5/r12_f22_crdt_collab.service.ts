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
import { Batch5PrismaClientLike } from './r12_f21_edge_perf.service';

export interface CrdtSnapshotPayload {
  contractVersion: 'contracts.collab.yjs.ws.v1';
  ownerId: 'OWN-06';
  documentId: string;
  stateVector: Record<string, number>;
  activeEditors: string[];
  snapshotDigestSha256: string;
  withinPropagationSla: boolean;
  createdByActorId: string;
}

export interface CreateCrdtSnapshotInput {
  idempotencyKey: string;
  documentId: string;
  stateVector: Record<string, number>;
  activeEditors: string[];
  encodedDeltaBase64: string;
}

export interface UpdateCrdtSnapshotInput {
  expectedVersion: number;
  status: 'SYNCED' | 'COMPACTED' | 'LOCKED';
  incomingStateVector?: Record<string, number>;
  activeEditors?: string[];
}

export function mergeVectorClocks(
  base: Record<string, number>,
  incoming: Record<string, number>
): Record<string, number> {
  const merged: Record<string, number> = { ...base };
  for (const [peer, clock] of Object.entries(incoming)) {
    merged[peer] = Math.max(merged[peer] ?? 0, clock);
  }
  return merged;
}

@Injectable()
export class R12F22CrdtCollabService {
  private readonly repo: PostisPrismaEntityRepository<CrdtSnapshotPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch5PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<CrdtSnapshotPayload>(
      'R12-F22',
      'com.meridian.r12.r11_crdt_multiplayer_co_editing_presence.v1',
      () => db.postisCollabCrdtSnapshotsF22,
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

  public async createSnapshot(
    tenantId: string,
    actorId: string,
    input: CreateCrdtSnapshotInput
  ): Promise<ProdEntityRecord<CrdtSnapshotPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const startedAt = performance.now();

    if (this.isTenantDegraded(tenantId)) {
      throw new ProdDomainError(
        503,
        'CRDT_DEGRADED_READ_ONLY',
        'CRDT collaborative writes are paused in read-only mode while WebSocket relay is degraded'
      );
    }

    const editors = Array.from(new Set(input.activeEditors));
    if (editors.length > 25) {
      throw new ProdDomainError(
        400,
        'CRDT_EDITOR_CEILING_EXCEEDED',
        'Concurrent editor limit (25) exceeded for <40ms CRDT propagation SLA'
      );
    }

    const snapshotDigestSha256 = createHash('sha256')
      .update(
        `${tenantId}:${input.documentId}:${
          input.encodedDeltaBase64
        }:${JSON.stringify(input.stateVector)}`
      )
      .digest('hex');
    const elapsedMs = Math.max(0, Math.round(performance.now() - startedAt));

    const payload: CrdtSnapshotPayload = {
      contractVersion: 'contracts.collab.yjs.ws.v1',
      ownerId: 'OWN-06',
      documentId: input.documentId,
      stateVector: input.stateVector,
      activeEditors: editors,
      snapshotDigestSha256,
      withinPropagationSla: elapsedMs < 40,
      createdByActorId: actorId,
    };

    const res = await this.repo.createIdempotent({
      tenantId,
      idempotencyKey: input.idempotencyKey,
      status: 'SYNCED',
      payload,
      degradedFallback: false,
      latencyMs: elapsedMs,
      quotaCost: 1,
    });
    return res.record;
  }

  public async listSnapshots(
    tenantId: string
  ): Promise<ProdEntityRecord<CrdtSnapshotPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getSnapshot(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<CrdtSnapshotPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'CRDT_SNAPSHOT_NOT_FOUND',
        `CRDT snapshot "${id}" not found`
      );
    }
    return rec;
  }

  public async mergeSnapshot(
    tenantId: string,
    id: string,
    input: UpdateCrdtSnapshotInput
  ): Promise<ProdEntityRecord<CrdtSnapshotPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const startedAt = performance.now();
    const existing = await this.getSnapshot(tenantId, id);
    if (
      existing.version === 1 &&
      !verifyAuditHmac(
        existing.auditChecksum,
        'R12-F22',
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

    const mergedVector = input.incomingStateVector
      ? mergeVectorClocks(
          existing.payload.stateVector,
          input.incomingStateVector
        )
      : existing.payload.stateVector;

    const nextPayload: CrdtSnapshotPayload = {
      ...existing.payload,
      stateVector: mergedVector,
      activeEditors: input.activeEditors
        ? Array.from(new Set(input.activeEditors))
        : existing.payload.activeEditors,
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

  public async deleteSnapshot(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamProgress(tenantId: string, id: string): Promise<string> {
    const rec = await this.getSnapshot(tenantId, id);
    return formatSseEvent('crdt.collab.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      documentId: rec.payload.documentId,
      editorCount: rec.payload.activeEditors.length,
      status: rec.status,
      version: rec.version,
      cloudEventType:
        'com.meridian.r12.r11_crdt_multiplayer_co_editing_presence.v1',
      checksum: rec.auditChecksum,
    });
  }
}
