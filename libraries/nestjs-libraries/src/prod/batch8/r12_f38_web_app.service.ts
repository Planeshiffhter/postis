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

export interface WebWorkspaceSessionPayload {
  contractVersion: 'contracts.ui.webshell.npm.v1';
  ownerId: 'COL-21';
  userId: string;
  activeRoute:
    | '/calendar'
    | '/compose'
    | '/analytics'
    | '/approvals'
    | '/channels';
  commandPaletteEnabled: boolean;
  wcagCriticalViolations: number;
  lcpMs: number;
  clsScore: number;
  inpMs: number;
  meetsCoreWebVitals: boolean;
  createdByActorId: string;
}

export interface CreateWebWorkspaceSessionInput {
  idempotencyKey: string;
  activeRoute:
    | '/calendar'
    | '/compose'
    | '/analytics'
    | '/approvals'
    | '/channels';
  commandPaletteEnabled: boolean;
  wcagCriticalViolations: number;
  lcpMs: number;
  clsScore: number;
  inpMs: number;
}

export interface UpdateWebWorkspaceSessionInput {
  expectedVersion: number;
  status: 'ACTIVE' | 'STANDALONE_DEGRADED' | 'SIGNED_OUT';
  activeRoute?:
    | '/calendar'
    | '/compose'
    | '/analytics'
    | '/approvals'
    | '/channels';
}

@Injectable()
export class R12F38WebAppSessionService {
  private readonly repo: PostisPrismaEntityRepository<WebWorkspaceSessionPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch8PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<WebWorkspaceSessionPayload>(
      'R12-F38',
      'com.meridian.r12.standalone_web_application.v1',
      () => db.postisWebWorkspaceSessionsF38,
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

  public async bootstrapSession(
    tenantId: string,
    actorId: string,
    input: CreateWebWorkspaceSessionInput
  ): Promise<ProdEntityRecord<WebWorkspaceSessionPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    if (this.circuitBreaker.isOpen(tenantId)) {
      throw new ProdDomainError(
        503,
        'CIRCUIT_BREAKER_OPEN',
        'Circuit breaker is open for tenant'
      );
    }

    if (input.wcagCriticalViolations > 0) {
      throw new ProdDomainError(
        400,
        'WCAG_22_AA_VIOLATION',
        'Standalone web shell requires 0 critical WCAG 2.2 AA accessibility violations'
      );
    }

    const meetsCoreWebVitals =
      input.lcpMs < 1200 && input.clsScore < 0.05 && input.inpMs < 100;
    const degraded = this.degradedTenants.has(tenantId);

    const payload: WebWorkspaceSessionPayload = {
      contractVersion: 'contracts.ui.webshell.npm.v1',
      ownerId: 'COL-21',
      userId: actorId,
      activeRoute: input.activeRoute,
      commandPaletteEnabled: input.commandPaletteEnabled,
      wcagCriticalViolations: input.wcagCriticalViolations,
      lcpMs: input.lcpMs,
      clsScore: input.clsScore,
      inpMs: input.inpMs,
      meetsCoreWebVitals,
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: degraded ? 'STANDALONE_DEGRADED' : 'ACTIVE',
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

  public async listSessions(
    tenantId: string
  ): Promise<ProdEntityRecord<WebWorkspaceSessionPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getSession(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<WebWorkspaceSessionPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'WEB_SESSION_NOT_FOUND',
        `Web workspace session "${id}" not found`
      );
    }
    if (
      rec.version === 1 &&
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F38',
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
    input: UpdateWebWorkspaceSessionInput
  ): Promise<ProdEntityRecord<WebWorkspaceSessionPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.getSession(tenantId, id);
    const updatedPayload: WebWorkspaceSessionPayload = {
      ...existing.payload,
      activeRoute: input.activeRoute ?? existing.payload.activeRoute,
    };
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: updatedPayload,
      degradedFallback: input.status === 'STANDALONE_DEGRADED',
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
    });
  }

  public async deleteSession(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamProgress(tenantId: string, id: string): Promise<string> {
    const rec = await this.getSession(tenantId, id);
    return formatSseEvent('webapp.session.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      activeRoute: rec.payload.activeRoute,
      meetsCoreWebVitals: rec.payload.meetsCoreWebVitals,
      status: rec.status,
      version: rec.version,
      cloudEventType: 'com.meridian.r12.standalone_web_application.v1',
      checksum: rec.auditChecksum,
    });
  }
}
