import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { performance } from 'perf_hooks';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { getValidatedSigningSecret } from '@gitroom/nestjs-libraries/security/postis-env';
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

export interface RateLimitOrchestrationPayload {
  contractVersion: 'internal.bullmq_ratelimit.v1';
  ownerId: 'R12';
  crossRepoRefs: ['R07'];
  provider: 'x' | 'linkedin' | 'instagram' | 'threads' | 'youtube';
  priorityTier: 'P0_LAUNCH' | 'P1_SCHEDULED' | 'P2_BACKFILL';
  backoffAttempt: number;
  nextJitterDelayMs: number;
  observedDropRatePct: number;
  meets9998PublishSla: boolean;
  encryptedTokenVault: {
    alg: 'aes-256-gcm';
    ivHex: string;
    authTagHex: string;
    ciphertextHex: string;
  };
  createdByActorId: string;
}

export interface CreateRateLimitOrchestrationInput {
  idempotencyKey: string;
  provider: 'x' | 'linkedin' | 'instagram' | 'threads' | 'youtube';
  priorityTier: 'P0_LAUNCH' | 'P1_SCHEDULED' | 'P2_BACKFILL';
  rawProviderToken: string;
  backoffAttempt: number;
  observedDropRatePct: number;
}

export interface UpdateRateLimitOrchestrationInput {
  expectedVersion: number;
  status: 'SCHEDULED' | 'JITTER_QUEUED' | 'DISPATCHED';
  backoffAttempt?: number;
}

function encryptVaultToken(plaintext: string) {
  const key = createHash('sha256').update(getValidatedSigningSecret()).digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return {
    alg: 'aes-256-gcm' as const,
    ivHex: iv.toString('hex'),
    authTagHex: cipher.getAuthTag().toString('hex'),
    ciphertextHex: enc.toString('hex'),
  };
}

function computeJitterDelayMs(attempt: number): number {
  const baseMs = Math.min(60_000, 1000 * Math.pow(2, Math.max(0, attempt)));
  const jitter = Math.round(baseMs * 0.25);
  return baseMs + jitter;
}

@Injectable()
export class R12F47RateLimitOrchestratorService {
  private readonly repo: PostisPrismaEntityRepository<RateLimitOrchestrationPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch10PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<RateLimitOrchestrationPayload>(
      'R12-F47',
      'com.meridian.r12.bullmq_rate_limit_backoff_orchestrator.v1',
      () => db.postisRateLimitOrchestrationsF47,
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

  public async createOrchestration(
    tenantId: string,
    actorId: string,
    input: CreateRateLimitOrchestrationInput
  ): Promise<ProdEntityRecord<RateLimitOrchestrationPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    if (this.circuitBreaker.isOpen(tenantId)) {
      throw new ProdDomainError(
        503,
        'CIRCUIT_BREAKER_OPEN',
        'Circuit breaker is open for tenant'
      );
    }

    if (input.observedDropRatePct >= 0.02) {
      throw new ProdDomainError(
        400,
        'PUBLISH_SLA_DROP_RATE_BREACH',
        `Observed drop rate ${input.observedDropRatePct}% violates < 0.02% SLA`
      );
    }

    const isOutageFallback = this.degradedTenants.has(tenantId);
    const nextJitterDelayMs = computeJitterDelayMs(input.backoffAttempt);
    const latencyMs = Math.max(1, Math.round(performance.now() - start));

    const payload: RateLimitOrchestrationPayload = {
      contractVersion: 'internal.bullmq_ratelimit.v1',
      ownerId: 'R12',
      crossRepoRefs: ['R07'],
      provider: input.provider,
      priorityTier: input.priorityTier,
      backoffAttempt: input.backoffAttempt,
      nextJitterDelayMs,
      observedDropRatePct: input.observedDropRatePct,
      meets9998PublishSla: input.observedDropRatePct < 0.02,
      encryptedTokenVault: encryptVaultToken(input.rawProviderToken),
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: isOutageFallback ? 'JITTER_QUEUED' : 'SCHEDULED',
        payload,
        degradedFallback: isOutageFallback,
        latencyMs,
      });
      return res.record;
    } catch (err) {
      this.circuitBreaker.recordFailure(tenantId);
      throw err;
    }
  }

  public async listOrchestrations(
    tenantId: string
  ): Promise<ProdEntityRecord<RateLimitOrchestrationPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getOrchestration(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<RateLimitOrchestrationPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'ORCHESTRATION_NOT_FOUND',
        `Rate-limit orchestration "${id}" not found`
      );
    }
    if (
      rec.version === 1 &&
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F47',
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

  public async updateOrchestration(
    tenantId: string,
    id: string,
    input: UpdateRateLimitOrchestrationInput
  ): Promise<ProdEntityRecord<RateLimitOrchestrationPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.getOrchestration(tenantId, id);
    const nextAttempt = input.backoffAttempt ?? existing.payload.backoffAttempt;
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: {
        ...existing.payload,
        backoffAttempt: nextAttempt,
        nextJitterDelayMs: computeJitterDelayMs(nextAttempt),
      },
      degradedFallback: input.status === 'JITTER_QUEUED',
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
    });
  }

  public async deleteOrchestration(
    tenantId: string,
    id: string
  ): Promise<{ deleted: true; id: string }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    await this.repo.deleteEntity(tenantId, id);
    return { deleted: true, id };
  }

  public async streamOrchestration(
    tenantId: string,
    id: string
  ): Promise<string> {
    const rec = await this.getOrchestration(tenantId, id);
    return formatSseEvent('ratelimit.orchestrator.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      status: rec.status,
      provider: rec.payload.provider,
      nextJitterDelayMs: rec.payload.nextJitterDelayMs,
      meets9998PublishSla: rec.payload.meets9998PublishSla,
      version: rec.version,
    });
  }
}
