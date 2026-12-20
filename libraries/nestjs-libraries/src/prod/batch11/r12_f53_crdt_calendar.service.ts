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
import { Batch11PrismaClientLike } from './r12_f51_evergreen_recycle.service';

export interface CrdtCalendarSessionPayload {
  contractVersion: 'internal.r11_crdt_calendar.v1';
  ownerId: 'R12';
  crossRepoRefs: ['R11', 'R22'];
  calendarRoomId: string;
  r22WorkspaceAcl: string;
  lamportClock: number;
  cursorSyncLatencyMs: number;
  withinFiftyMsCursorSla: boolean;
  offlineMerged: boolean;
  createdByActorId: string;
}

export interface CreateCrdtCalendarInput {
  idempotencyKey: string;
  calendarRoomId: string;
  r22WorkspaceAcl: string;
  lamportClock: number;
  cursorSyncLatencyMs: number;
  offlineMerged?: boolean;
}

export interface UpdateCrdtCalendarInput {
  expectedVersion: number;
  status: 'SYNCED' | 'MERGED_OFFLINE' | 'LOCKED';
  lamportClock: number;
  offlineMerged?: boolean;
}

@Injectable()
export class R12F53CrdtCalendarService {
  private readonly repo: PostisPrismaEntityRepository<CrdtCalendarSessionPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch11PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<CrdtCalendarSessionPayload>(
      'R12-F53',
      'com.meridian.r12.live_crdt_calendar_co_editing.v1',
      () => db.postisCrdtCalendarSessionsF53,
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

  public async createSession(
    tenantId: string,
    actorId: string,
    input: CreateCrdtCalendarInput
  ): Promise<ProdEntityRecord<CrdtCalendarSessionPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    if (this.circuitBreaker.isOpen(tenantId)) {
      throw new ProdDomainError(
        503,
        'CIRCUIT_BREAKER_OPEN',
        'Circuit breaker is open for tenant'
      );
    }

    const offlineMerged =
      Boolean(input.offlineMerged) || this.degradedTenants.has(tenantId);
    const latencyMs = Math.max(1, Math.round(performance.now() - start));
    const payload: CrdtCalendarSessionPayload = {
      contractVersion: 'internal.r11_crdt_calendar.v1',
      ownerId: 'R12',
      crossRepoRefs: ['R11', 'R22'],
      calendarRoomId: input.calendarRoomId,
      r22WorkspaceAcl: input.r22WorkspaceAcl,
      lamportClock: input.lamportClock,
      cursorSyncLatencyMs: input.cursorSyncLatencyMs,
      withinFiftyMsCursorSla: input.cursorSyncLatencyMs < 50,
      offlineMerged,
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: offlineMerged ? 'MERGED_OFFLINE' : 'SYNCED',
        payload,
        degradedFallback: offlineMerged,
        latencyMs,
      });
      return res.record;
    } catch (err) {
      this.circuitBreaker.recordFailure(tenantId);
      throw err;
    }
  }

  public async listSessions(
    tenantId: string
  ): Promise<ProdEntityRecord<CrdtCalendarSessionPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getSession(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<CrdtCalendarSessionPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'CRDT_SESSION_NOT_FOUND',
        `CRDT calendar session "${id}" not found`
      );
    }
    if (
      rec.version === 1 &&
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F53',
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

  public async updateSession(
    tenantId: string,
    id: string,
    input: UpdateCrdtCalendarInput
  ): Promise<ProdEntityRecord<CrdtCalendarSessionPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.getSession(tenantId, id);
    if (input.lamportClock <= existing.payload.lamportClock) {
      throw new ProdDomainError(
        409,
        'LAMPORT_CLOCK_REGRESSION',
        `Incoming Lamport clock ${input.lamportClock} must exceed current ${existing.payload.lamportClock}`
      );
    }
    const merged = Boolean(input.offlineMerged);
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: {
        ...existing.payload,
        lamportClock: input.lamportClock,
        offlineMerged: merged,
      },
      degradedFallback: merged,
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
    });
  }

  public async deleteSession(
    tenantId: string,
    id: string
  ): Promise<{ deleted: true; id: string }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    await this.repo.deleteEntity(tenantId, id);
    return { deleted: true, id };
  }

  public async streamSession(tenantId: string, id: string): Promise<string> {
    const rec = await this.getSession(tenantId, id);
    return formatSseEvent('crdt.calendar.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      status: rec.status,
      lamportClock: rec.payload.lamportClock,
      withinFiftyMsCursorSla: rec.payload.withinFiftyMsCursorSla,
      version: rec.version,
    });
  }
}
