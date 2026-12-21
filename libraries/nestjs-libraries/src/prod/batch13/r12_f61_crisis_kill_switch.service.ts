import { createHmac } from 'node:crypto';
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

export interface Batch13PrismaClientLike {
  postisCrisisKillSwitchesF61: PrismaModelDelegate;
  postisUgcRightsVaultF62: PrismaModelDelegate;
  postisExecClientReportsF63: PrismaModelDelegate;
  postisNewsletterDigestsF64: PrismaModelDelegate;
  postisBulkPostSyncF65: PrismaModelDelegate;
  postisTenantQuotaLedger: PrismaQuotaLedgerDelegate;
}

export interface CrisisKillSwitchPayload {
  contractVersion: 'internal.crisis_kill_switch.v1';
  ownerId: 'R12';
  crossRepoRefs: ['R22', 'R03'];
  workspaceKey: string;
  reason: string;
  r22ExecAuthorized: true;
  inFlightJobsPreSendBlocked: number;
  freezeLatencyMs: number;
  withinFreezeSla: boolean;
  killSwitchSignatureHex: string;
  createdByActorId: string;
}

export interface CreateCrisisKillSwitchInput {
  idempotencyKey: string;
  workspaceKey: string;
  reason: string;
  r22ExecAuthorized: boolean;
  inFlightJobsPreSendBlocked?: number;
}

export interface UpdateCrisisKillSwitchInput {
  expectedVersion: number;
  status: 'FROZEN' | 'FROZEN_DB_FALLBACK' | 'RESUMED';
}

@Injectable()
export class R12F61CrisisKillSwitchService {
  private readonly repo: PostisPrismaEntityRepository<CrisisKillSwitchPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch13PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<CrisisKillSwitchPayload>(
      'R12-F61',
      'com.meridian.r12.crisis_pause_global_kill_switch.v1',
      () => db.postisCrisisKillSwitchesF61,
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

  public async activatePause(
    tenantId: string,
    actorId: string,
    input: CreateCrisisKillSwitchInput
  ): Promise<ProdEntityRecord<CrisisKillSwitchPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    if (this.circuitBreaker.isOpen(tenantId)) {
      throw new ProdDomainError(
        503,
        'CIRCUIT_BREAKER_OPEN',
        'Circuit breaker is open for tenant'
      );
    }
    if (!input.r22ExecAuthorized) {
      throw new ProdDomainError(
        403,
        'R22_EXEC_TRIGGER_REQUIRED',
        'Global crisis kill-switch requires R22 exec-level authorization'
      );
    }

    const isDegraded = this.degradedTenants.has(tenantId);
    const killSwitchSignatureHex = createHmac(
      'sha256',
      getValidatedSigningSecret()
    )
      .update(`kill-switch:${tenantId}:${input.workspaceKey}:${input.reason}`)
      .digest('hex');

    const freezeLatencyMs = Math.max(1, Math.round(performance.now() - start));
    const payload: CrisisKillSwitchPayload = {
      contractVersion: 'internal.crisis_kill_switch.v1',
      ownerId: 'R12',
      crossRepoRefs: ['R22', 'R03'],
      workspaceKey: input.workspaceKey,
      reason: input.reason,
      r22ExecAuthorized: true,
      inFlightJobsPreSendBlocked: input.inFlightJobsPreSendBlocked ?? 0,
      freezeLatencyMs,
      withinFreezeSla: freezeLatencyMs < 500,
      killSwitchSignatureHex,
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: isDegraded ? 'FROZEN_DB_FALLBACK' : 'FROZEN',
        payload,
        degradedFallback: isDegraded,
        latencyMs: freezeLatencyMs,
      });
      return res.record;
    } catch (err) {
      this.circuitBreaker.recordFailure(tenantId);
      throw err;
    }
  }

  public async listPauses(
    tenantId: string
  ): Promise<ProdEntityRecord<CrisisKillSwitchPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getPause(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<CrisisKillSwitchPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'CRISIS_PAUSE_NOT_FOUND',
        `Crisis pause "${id}" not found`
      );
    }
    if (
      rec.version === 1 &&
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F61',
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

  public async updatePause(
    tenantId: string,
    id: string,
    input: UpdateCrisisKillSwitchInput
  ): Promise<ProdEntityRecord<CrisisKillSwitchPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.getPause(tenantId, id);
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: existing.payload,
      degradedFallback: input.status === 'FROZEN_DB_FALLBACK',
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
    });
  }

  public async deletePause(
    tenantId: string,
    id: string
  ): Promise<{ deleted: true; id: string }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    await this.repo.deleteEntity(tenantId, id);
    return { deleted: true, id };
  }

  public async streamPause(tenantId: string, id: string): Promise<string> {
    const rec = await this.getPause(tenantId, id);
    return formatSseEvent('crisis.pause.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      status: rec.status,
      withinFreezeSla: rec.payload.withinFreezeSla,
      inFlightJobsPreSendBlocked: rec.payload.inFlightJobsPreSendBlocked,
      version: rec.version,
    });
  }
}
