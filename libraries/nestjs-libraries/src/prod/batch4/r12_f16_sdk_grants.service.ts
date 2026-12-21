import { Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';
import { performance } from 'perf_hooks';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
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

export interface Batch4PrismaClientLike {
  postisApiKeyGrantsF16: PrismaModelDelegate;
  postisStoragePartitionCatalogF17: PrismaModelDelegate;
  postisSecurityAuditLedgerF18: PrismaModelDelegate;
  postisOnboardingProgressF19: PrismaModelDelegate;
  postisBillingEntitlementsF20: PrismaModelDelegate;
  postisTenantQuotaLedger: PrismaQuotaLedgerDelegate;
}

export interface ApiKeyGrantPayload {
  contractVersion: 'internal.core.v1';
  frozenApiVersion: 'v1.0';
  ownerId: 'R12';
  grantName: string;
  sdkTarget: 'typescript' | 'python' | 'go';
  scopes: string[];
  keyPrefix: string;
  keySha256Hash: string;
  schemaDigestSha256: string;
  withinGatewaySla: boolean;
  createdByActorId: string;
}

export interface CreateApiKeyGrantInput {
  idempotencyKey: string;
  grantName: string;
  sdkTarget: 'typescript' | 'python' | 'go';
  scopes: string[];
  openApiContractText: string;
}

export interface UpdateApiKeyGrantInput {
  expectedVersion: number;
  status: 'ACTIVE' | 'ROTATED' | 'REVOKED';
  scopes?: string[];
}

@Injectable()
export class R12F16SdkGrantsService {
  private readonly repo: PostisPrismaEntityRepository<ApiKeyGrantPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch4PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<ApiKeyGrantPayload>(
      'R12-F16',
      'com.meridian.r12.frozen_v1_0_openapi_grpc_typed_client_sdks.v1',
      () => db.postisApiKeyGrantsF16,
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

  public async issueSdkGrant(
    tenantId: string,
    actorId: string,
    input: CreateApiKeyGrantInput
  ): Promise<ProdEntityRecord<ApiKeyGrantPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const startedAt = performance.now();

    const rawSecret = `postis_v1_${randomBytes(24).toString('hex')}`;
    const keyPrefix = rawSecret.slice(0, 16);
    const keySha256Hash = createHash('sha256').update(rawSecret).digest('hex');
    const schemaDigestSha256 = createHash('sha256')
      .update(input.openApiContractText)
      .digest('hex');

    const elapsedMs = Math.max(0, Math.round(performance.now() - startedAt));
    const payload: ApiKeyGrantPayload = {
      contractVersion: 'internal.core.v1',
      frozenApiVersion: 'v1.0',
      ownerId: 'R12',
      grantName: input.grantName,
      sdkTarget: input.sdkTarget,
      scopes: Array.from(new Set(input.scopes)),
      keyPrefix,
      keySha256Hash,
      schemaDigestSha256,
      withinGatewaySla: elapsedMs < 15,
      createdByActorId: actorId,
    };

    const res = await this.repo.createIdempotent({
      tenantId,
      idempotencyKey: input.idempotencyKey,
      status: 'ACTIVE',
      payload,
      degradedFallback: this.isTenantDegraded(tenantId),
      latencyMs: elapsedMs,
      quotaCost: 1,
    });
    return res.record;
  }

  public async listSdkGrants(
    tenantId: string
  ): Promise<ProdEntityRecord<ApiKeyGrantPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getSdkGrant(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<ApiKeyGrantPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'SDK_GRANT_NOT_FOUND',
        `SDK grant "${id}" not found`
      );
    }
    return rec;
  }

  public async updateSdkGrant(
    tenantId: string,
    id: string,
    input: UpdateApiKeyGrantInput
  ): Promise<ProdEntityRecord<ApiKeyGrantPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const startedAt = performance.now();
    const existing = await this.getSdkGrant(tenantId, id);
    if (
      existing.version === 1 &&
      !verifyAuditHmac(
        existing.auditChecksum,
        'R12-F16',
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

    if (existing.status === 'REVOKED' && input.status === 'ACTIVE') {
      throw new ProdDomainError(
        409,
        'REVOKED_GRANT_CANNOT_REACTIVATE',
        'Revoked API key grants cannot be reactivated; issue a new grant instead'
      );
    }

    const nextPayload: ApiKeyGrantPayload = {
      ...existing.payload,
      scopes: input.scopes
        ? Array.from(new Set(input.scopes))
        : existing.payload.scopes,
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

  public async deleteSdkGrant(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamProgress(tenantId: string, id: string): Promise<string> {
    const rec = await this.getSdkGrant(tenantId, id);
    return formatSseEvent('sdk.grant.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      sdkTarget: rec.payload.sdkTarget,
      status: rec.status,
      version: rec.version,
      cloudEventType:
        'com.meridian.r12.frozen_v1_0_openapi_grpc_typed_client_sdks.v1',
      checksum: rec.auditChecksum,
    });
  }
}
