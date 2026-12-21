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
import { Batch8PrismaClientLike } from './r12_f36_geo_replication.service';

export interface PlatformBindingPayload {
  contractVersion: 'contracts.platform.sdk.p1_p8.v1';
  ownerId: 'COL-23';
  platformId: string;
  participatingRepos: string[];
  zedTokenSha256: string;
  sdkHopOverheadMs: number;
  withinSdkHopSla: boolean;
  standaloneModeGuaranteed: boolean;
  fallbackReason?: string;
  createdByActorId: string;
}

export interface CreatePlatformBindingInput {
  idempotencyKey: string;
  platformId: string;
  participatingRepos: string[];
  sdkHopOverheadMs: number;
  zedTokenPlain: string;
  standaloneModeGuaranteed: boolean;
}

export interface UpdatePlatformBindingInput {
  expectedVersion: number;
  status: 'BOUND' | 'STANDALONE_FALLBACK' | 'UNBOUND';
  fallbackReason?: string;
}

@Injectable()
export class R12F40PlatformIntegrationService {
  private readonly repo: PostisPrismaEntityRepository<PlatformBindingPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch8PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<PlatformBindingPayload>(
      'R12-F40',
      'com.meridian.r12.final_platform_integration_p1_meridian_revenue_o.v1',
      () => db.postisPlatformIntegrationBindingsF40,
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

  public async createBinding(
    tenantId: string,
    actorId: string,
    input: CreatePlatformBindingInput
  ): Promise<ProdEntityRecord<PlatformBindingPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    if (this.circuitBreaker.isOpen(tenantId)) {
      throw new ProdDomainError(
        503,
        'CIRCUIT_BREAKER_OPEN',
        'Circuit breaker is open for tenant'
      );
    }

    if (!input.standaloneModeGuaranteed) {
      throw new ProdDomainError(
        400,
        'STANDALONE_GUARANTEE_REQUIRED',
        'P1 Meridian Revenue OS integration must preserve standalone L1 operation'
      );
    }

    const degraded = this.degradedTenants.has(tenantId);
    const zedTokenSha256 = createHash('sha256')
      .update(`${tenantId}|${input.platformId}|${input.zedTokenPlain}`)
      .digest('hex');

    const payload: PlatformBindingPayload = {
      contractVersion: 'contracts.platform.sdk.p1_p8.v1',
      ownerId: 'COL-23',
      platformId: input.platformId,
      participatingRepos: input.participatingRepos,
      zedTokenSha256,
      sdkHopOverheadMs: input.sdkHopOverheadMs,
      withinSdkHopSla: input.sdkHopOverheadMs < 25,
      standaloneModeGuaranteed: true,
      fallbackReason: degraded ? 'OWNxx_PROVIDER_UNAVAILABLE' : undefined,
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: degraded ? 'STANDALONE_FALLBACK' : 'BOUND',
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

  public async listBindings(
    tenantId: string
  ): Promise<ProdEntityRecord<PlatformBindingPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getBinding(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<PlatformBindingPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'PLATFORM_BINDING_NOT_FOUND',
        `Platform integration binding "${id}" not found`
      );
    }
    if (
      rec.version === 1 &&
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F40',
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

  public async updateBinding(
    tenantId: string,
    id: string,
    input: UpdatePlatformBindingInput
  ): Promise<ProdEntityRecord<PlatformBindingPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.getBinding(tenantId, id);
    const updatedPayload: PlatformBindingPayload = {
      ...existing.payload,
      fallbackReason: input.fallbackReason ?? existing.payload.fallbackReason,
    };
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: updatedPayload,
      degradedFallback: input.status === 'STANDALONE_FALLBACK',
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
    });
  }

  public async deleteBinding(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamProgress(tenantId: string, id: string): Promise<string> {
    const rec = await this.getBinding(tenantId, id);
    return formatSseEvent('platform.integration.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      platformId: rec.payload.platformId,
      withinSdkHopSla: rec.payload.withinSdkHopSla,
      status: rec.status,
      version: rec.version,
      cloudEventType:
        'com.meridian.r12.final_platform_integration_p1_meridian_revenue_o.v1',
      checksum: rec.auditChecksum,
    });
  }
}
