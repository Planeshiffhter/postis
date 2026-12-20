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
import { Batch10PrismaClientLike } from './r12_f46_support_escalation.service';

export interface ExecGhostwritingPayload {
  contractVersion: 'internal.exec_ghostwriting.v1';
  ownerId: 'R12';
  crossRepoRefs: ['R22', 'R03', 'R38'];
  execProfileHandle: string;
  authMode: 'ZERO_PASSWORD_OAUTH';
  r22DelegateTuple: string;
  r38VoiceMatchScore: number;
  tokenExpiryDaysRemaining: number;
  expiryAlertTriggered: boolean;
  execApproved: boolean;
  createdByActorId: string;
}

export interface CreateExecGhostwritingInput {
  idempotencyKey: string;
  execProfileHandle: string;
  authMode: 'ZERO_PASSWORD_OAUTH' | 'PASSWORD_LEGACY';
  r22DelegateTuple: string;
  r38VoiceMatchScore: number;
  tokenExpiryDaysRemaining: number;
}

export interface UpdateExecGhostwritingInput {
  expectedVersion: number;
  status: 'DRAFT_PENDING_EXEC' | 'EXEC_APPROVED' | 'PUBLISHED';
  execApproved?: boolean;
}

@Injectable()
export class R12F48ExecGhostwritingService {
  private readonly repo: PostisPrismaEntityRepository<ExecGhostwritingPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch10PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<ExecGhostwritingPayload>(
      'R12-F48',
      'com.meridian.r12.employee_advocacy_exec_ghostwriting.v1',
      () => db.postisExecGhostwritingQueuesF48,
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

  public async createDraft(
    tenantId: string,
    actorId: string,
    input: CreateExecGhostwritingInput
  ): Promise<ProdEntityRecord<ExecGhostwritingPayload>> {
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
        'EXEC_GHOSTWRITING_DEGRADED_FAIL_CLOSED',
        'Executive ghostwriting queue fails closed while degraded'
      );
    }

    if (input.authMode !== 'ZERO_PASSWORD_OAUTH') {
      throw new ProdDomainError(
        400,
        'ZERO_PASSWORD_OAUTH_REQUIRED',
        'Executive ghostwriting strictly requires zero-password OAuth delegation'
      );
    }

    if (input.r38VoiceMatchScore < 0.75) {
      throw new ProdDomainError(
        400,
        'R38_VOICE_MATCH_BELOW_THRESHOLD',
        `Executive voice match score ${input.r38VoiceMatchScore} is below 0.75`
      );
    }

    const expiryAlertTriggered = input.tokenExpiryDaysRemaining <= 7;
    const latencyMs = Math.max(1, Math.round(performance.now() - start));
    const payload: ExecGhostwritingPayload = {
      contractVersion: 'internal.exec_ghostwriting.v1',
      ownerId: 'R12',
      crossRepoRefs: ['R22', 'R03', 'R38'],
      execProfileHandle: input.execProfileHandle,
      authMode: 'ZERO_PASSWORD_OAUTH',
      r22DelegateTuple: input.r22DelegateTuple,
      r38VoiceMatchScore: input.r38VoiceMatchScore,
      tokenExpiryDaysRemaining: input.tokenExpiryDaysRemaining,
      expiryAlertTriggered,
      execApproved: false,
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: 'DRAFT_PENDING_EXEC',
        payload,
        degradedFallback: expiryAlertTriggered,
        latencyMs,
      });
      return res.record;
    } catch (err) {
      this.circuitBreaker.recordFailure(tenantId);
      throw err;
    }
  }

  public async listDrafts(
    tenantId: string
  ): Promise<ProdEntityRecord<ExecGhostwritingPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getDraft(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<ExecGhostwritingPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'EXEC_DRAFT_NOT_FOUND',
        `Executive ghostwriting draft "${id}" not found`
      );
    }
    if (
      rec.version === 1 &&
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F48',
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

  public async updateDraft(
    tenantId: string,
    id: string,
    input: UpdateExecGhostwritingInput
  ): Promise<ProdEntityRecord<ExecGhostwritingPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.getDraft(tenantId, id);
    const nextApproved = input.execApproved ?? existing.payload.execApproved;

    if (input.status === 'PUBLISHED' && !nextApproved) {
      throw new ProdDomainError(
        409,
        'EXEC_APPROVAL_REQUIRED_BEFORE_PUBLISH',
        'Cannot publish an executive ghostwritten draft without executive signoff'
      );
    }

    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: {
        ...existing.payload,
        execApproved: nextApproved,
      },
      degradedFallback: existing.payload.expiryAlertTriggered,
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
    });
  }

  public async deleteDraft(
    tenantId: string,
    id: string
  ): Promise<{ deleted: true; id: string }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    await this.repo.deleteEntity(tenantId, id);
    return { deleted: true, id };
  }

  public async streamDraft(tenantId: string, id: string): Promise<string> {
    const rec = await this.getDraft(tenantId, id);
    return formatSseEvent('exec.ghostwriting.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      status: rec.status,
      execProfileHandle: rec.payload.execProfileHandle,
      expiryAlertTriggered: rec.payload.expiryAlertTriggered,
      execApproved: rec.payload.execApproved,
      version: rec.version,
    });
  }
}
