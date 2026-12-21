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
import { Batch6PrismaClientLike } from './r12_f26_email_edge.service';

export interface VoiceTtsSessionPayload {
  contractVersion: 'contracts.audio.tts.http.v1';
  ownerId: 'OWN-09';
  locale: string;
  voiceProfile: string;
  codec: 'opus' | 'pcm16';
  vadThreshold: number;
  ttfaMs: number;
  withinTtfaSla: boolean;
  audioManifestSha256: string;
  createdByActorId: string;
}

export interface CreateVoiceTtsSessionInput {
  idempotencyKey: string;
  locale: string;
  voiceProfile: string;
  codec: 'opus' | 'pcm16';
  vadThreshold: number;
  transcriptText: string;
  estimatedTtfaMs?: number;
}

export interface UpdateVoiceTtsSessionInput {
  expectedVersion: number;
  status: 'STREAMING' | 'TEXT_TRANSCRIPT_FALLBACK' | 'COMPLETED';
  vadThreshold?: number;
}

@Injectable()
export class R12F29VoiceTtsService {
  private readonly repo: PostisPrismaEntityRepository<VoiceTtsSessionPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch6PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<VoiceTtsSessionPayload>(
      'R12-F29',
      'com.meridian.r12.r02_multilingual_tts_r10_voice_command_mode.v1',
      () => db.postisAudioMediaSessionsF29,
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
    input: CreateVoiceTtsSessionInput
  ): Promise<ProdEntityRecord<VoiceTtsSessionPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    if (this.circuitBreaker.isOpen(tenantId)) {
      throw new ProdDomainError(
        503,
        'CIRCUIT_BREAKER_OPEN',
        'Circuit breaker is open for tenant'
      );
    }

    if (input.vadThreshold < 0.1 || input.vadThreshold > 0.95) {
      throw new ProdDomainError(
        400,
        'SILERO_VAD_THRESHOLD_OUT_OF_RANGE',
        'Silero VAD endpointing threshold must be within [0.1, 0.95]'
      );
    }

    const degraded = this.degradedTenants.has(tenantId);
    const measuredMs = Math.max(1, Math.round(performance.now() - start));
    const ttfaMs = input.estimatedTtfaMs ?? measuredMs;
    const audioManifestSha256 = createHash('sha256')
      .update(
        `${tenantId}|${input.locale}|${input.voiceProfile}|${input.codec}|${input.transcriptText}`
      )
      .digest('hex');

    const payload: VoiceTtsSessionPayload = {
      contractVersion: 'contracts.audio.tts.http.v1',
      ownerId: 'OWN-09',
      locale: input.locale,
      voiceProfile: input.voiceProfile,
      codec: input.codec,
      vadThreshold: input.vadThreshold,
      ttfaMs,
      withinTtfaSla: ttfaMs < 220,
      audioManifestSha256,
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: degraded ? 'TEXT_TRANSCRIPT_FALLBACK' : 'STREAMING',
        payload,
        degradedFallback: degraded,
        latencyMs: measuredMs,
      });
      return res.record;
    } catch (err) {
      this.circuitBreaker.recordFailure(tenantId);
      throw err;
    }
  }

  public async listSessions(
    tenantId: string
  ): Promise<ProdEntityRecord<VoiceTtsSessionPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getSession(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<VoiceTtsSessionPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'VOICE_SESSION_NOT_FOUND',
        `Record "${id}" not found`
      );
    }
    if (
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F29',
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
    input: UpdateVoiceTtsSessionInput
  ): Promise<ProdEntityRecord<VoiceTtsSessionPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.repo.getById(tenantId, id);
    if (!existing) {
      throw new ProdDomainError(
        404,
        'VOICE_SESSION_NOT_FOUND',
        `Record "${id}" not found`
      );
    }
    if (
      input.vadThreshold !== undefined &&
      (input.vadThreshold < 0.1 || input.vadThreshold > 0.95)
    ) {
      throw new ProdDomainError(
        400,
        'SILERO_VAD_THRESHOLD_OUT_OF_RANGE',
        'Silero VAD endpointing threshold must be within [0.1, 0.95]'
      );
    }
    const updatedPayload: VoiceTtsSessionPayload = {
      ...existing.payload,
      vadThreshold: input.vadThreshold ?? existing.payload.vadThreshold,
    };
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: updatedPayload,
      degradedFallback: input.status === 'TEXT_TRANSCRIPT_FALLBACK',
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
    return formatSseEvent('voice.tts.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      locale: rec.payload.locale,
      codec: rec.payload.codec,
      ttfaMs: rec.payload.ttfaMs,
      status: rec.status,
      version: rec.version,
      cloudEventType:
        'com.meridian.r12.r02_multilingual_tts_r10_voice_command_mode.v1',
      checksum: rec.auditChecksum,
    });
  }
}
