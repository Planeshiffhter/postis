import { createHash, createHmac } from 'node:crypto';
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
import { Batch13PrismaClientLike } from './r12_f61_crisis_kill_switch.service';

export interface UgcRightsVaultPayload {
  contractVersion: 'internal.ugc_rights_vault.v1';
  ownerId: 'R12';
  crossRepoRefs: ['R33', 'R35', 'R03'];
  creatorHandle: string;
  assetUrl: string;
  r33EsignEnvelopeId: string;
  consentSigned: boolean;
  daysPending: number;
  clearedForRepost: boolean;
  rightsDigestSha256: string;
  esignSealHmacHex: string;
  createdByActorId: string;
}

export interface CreateUgcRightsInput {
  idempotencyKey: string;
  creatorHandle: string;
  assetUrl: string;
  r33EsignEnvelopeId: string;
  consentSigned: boolean;
  daysPending: number;
}

export interface UpdateUgcRightsInput {
  expectedVersion: number;
  status: 'CLEARED' | 'PENDING_DM' | 'AUTO_EXPIRED' | 'PUBLISHED_UGC';
  consentSigned?: boolean;
}

@Injectable()
export class R12F62UgcRightsVaultService {
  private readonly repo: PostisPrismaEntityRepository<UgcRightsVaultPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch13PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<UgcRightsVaultPayload>(
      'R12-F62',
      'com.meridian.r12.creator_ugc_rights_clearance_vault.v1',
      () => db.postisUgcRightsVaultF62,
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

  public async createClearance(
    tenantId: string,
    actorId: string,
    input: CreateUgcRightsInput
  ): Promise<ProdEntityRecord<UgcRightsVaultPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    if (this.circuitBreaker.isOpen(tenantId)) {
      throw new ProdDomainError(
        503,
        'CIRCUIT_BREAKER_OPEN',
        'Circuit breaker is open for tenant'
      );
    }

    const autoExpired = !input.consentSigned && input.daysPending >= 14;
    const clearedForRepost = input.consentSigned && !autoExpired;
    const status = autoExpired
      ? 'AUTO_EXPIRED'
      : clearedForRepost
      ? 'CLEARED'
      : 'PENDING_DM';

    const rightsDigestSha256 = createHash('sha256')
      .update(
        `${tenantId}|${input.creatorHandle}|${input.assetUrl}|${input.r33EsignEnvelopeId}`
      )
      .digest('hex');
    const esignSealHmacHex = createHmac('sha256', getValidatedSigningSecret())
      .update(`r33:${rightsDigestSha256}:${String(clearedForRepost)}`)
      .digest('hex');

    const latencyMs = Math.max(1, Math.round(performance.now() - start));
    const payload: UgcRightsVaultPayload = {
      contractVersion: 'internal.ugc_rights_vault.v1',
      ownerId: 'R12',
      crossRepoRefs: ['R33', 'R35', 'R03'],
      creatorHandle: input.creatorHandle,
      assetUrl: input.assetUrl,
      r33EsignEnvelopeId: input.r33EsignEnvelopeId,
      consentSigned: input.consentSigned,
      daysPending: input.daysPending,
      clearedForRepost,
      rightsDigestSha256,
      esignSealHmacHex,
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status,
        payload,
        degradedFallback: this.degradedTenants.has(tenantId) || autoExpired,
        latencyMs,
      });
      return res.record;
    } catch (err) {
      this.circuitBreaker.recordFailure(tenantId);
      throw err;
    }
  }

  public async listClearances(
    tenantId: string
  ): Promise<ProdEntityRecord<UgcRightsVaultPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getClearance(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<UgcRightsVaultPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'UGC_CLEARANCE_NOT_FOUND',
        `UGC rights clearance "${id}" not found`
      );
    }
    if (
      rec.version === 1 &&
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F62',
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

  public async updateClearance(
    tenantId: string,
    id: string,
    input: UpdateUgcRightsInput
  ): Promise<ProdEntityRecord<UgcRightsVaultPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.getClearance(tenantId, id);
    const nextSigned = input.consentSigned ?? existing.payload.consentSigned;
    if (input.status === 'PUBLISHED_UGC' && !nextSigned) {
      throw new ProdDomainError(
        409,
        'UGC_RIGHTS_NOT_CLEARED',
        'Cannot publish UGC without signed R33 usage-rights clearance'
      );
    }
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: {
        ...existing.payload,
        consentSigned: nextSigned,
        clearedForRepost: nextSigned,
      },
      degradedFallback: input.status === 'AUTO_EXPIRED',
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
    });
  }

  public async deleteClearance(
    tenantId: string,
    id: string
  ): Promise<{ deleted: true; id: string }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    await this.repo.deleteEntity(tenantId, id);
    return { deleted: true, id };
  }

  public async streamClearance(tenantId: string, id: string): Promise<string> {
    const rec = await this.getClearance(tenantId, id);
    return formatSseEvent('ugc.rights.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      status: rec.status,
      clearedForRepost: rec.payload.clearedForRepost,
      version: rec.version,
    });
  }
}
