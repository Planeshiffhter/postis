import { createHmac, timingSafeEqual } from 'node:crypto';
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

export interface Batch7PrismaClientLike {
  postisDeploymentReleaseMetaF31: PrismaModelDelegate;
  postisInstalledExtensionsF32: PrismaModelDelegate;
  postisI18nOverrideBundlesF33: PrismaModelDelegate;
  postisMobileSyncCursorsF34: PrismaModelDelegate;
  postisAutonomousAgentRunsF35: PrismaModelDelegate;
  postisTenantQuotaLedger: PrismaQuotaLedgerDelegate;
}

export interface SovereignReleasePayload {
  contractVersion: 'internal.core.v1';
  ownerId: 'R12';
  releaseTag: string;
  helmChartVersion: string;
  airGappedMode: boolean;
  allowExternalEgress: boolean;
  coldBootSeconds: number;
  withinBootSla: boolean;
  manifestHmacSha256: string;
  createdByActorId: string;
}

export interface CreateSovereignReleaseInput {
  idempotencyKey: string;
  releaseTag: string;
  helmChartVersion: string;
  airGappedMode: boolean;
  allowExternalEgress: boolean;
  coldBootSeconds: number;
  manifestHmacSha256?: string;
}

export interface UpdateSovereignReleaseInput {
  expectedVersion: number;
  status: 'RECONCILED' | 'STAGED_OFFLINE' | 'PROMOTED' | 'ROLLED_BACK';
}

export function signReleaseManifest(
  tenantId: string,
  releaseTag: string,
  helmChartVersion: string
): string {
  const secret = getValidatedSigningSecret();
  return createHmac('sha256', secret)
    .update(`${tenantId}|${releaseTag}|${helmChartVersion}`)
    .digest('hex');
}

export function verifyReleaseManifest(
  tenantId: string,
  releaseTag: string,
  helmChartVersion: string,
  providedHex: string
): boolean {
  const expected = signReleaseManifest(tenantId, releaseTag, helmChartVersion);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(providedHex, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

@Injectable()
export class R12F31SovereignDeployService {
  private readonly repo: PostisPrismaEntityRepository<SovereignReleasePayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch7PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<SovereignReleasePayload>(
      'R12-F31',
      'com.meridian.r12.air_gapped_sovereign_docker_helm_bundle.v1',
      () => db.postisDeploymentReleaseMetaF31,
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

  public async createRelease(
    tenantId: string,
    actorId: string,
    input: CreateSovereignReleaseInput
  ): Promise<ProdEntityRecord<SovereignReleasePayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    if (this.circuitBreaker.isOpen(tenantId)) {
      throw new ProdDomainError(
        503,
        'CIRCUIT_BREAKER_OPEN',
        'Circuit breaker is open for tenant'
      );
    }

    if (input.airGappedMode && input.allowExternalEgress) {
      throw new ProdDomainError(
        400,
        'AIRGAPPED_EGRESS_FORBIDDEN',
        'Air-gapped sovereign bundles cannot enable external internet egress'
      );
    }

    const expectedSig = signReleaseManifest(
      tenantId,
      input.releaseTag,
      input.helmChartVersion
    );
    if (
      input.manifestHmacSha256 &&
      !verifyReleaseManifest(
        tenantId,
        input.releaseTag,
        input.helmChartVersion,
        input.manifestHmacSha256
      )
    ) {
      throw new ProdDomainError(
        400,
        'MANIFEST_HMAC_INVALID',
        'Provided sovereign release manifest HMAC-SHA256 failed verification'
      );
    }

    const degraded = this.degradedTenants.has(tenantId);
    const payload: SovereignReleasePayload = {
      contractVersion: 'internal.core.v1',
      ownerId: 'R12',
      releaseTag: input.releaseTag,
      helmChartVersion: input.helmChartVersion,
      airGappedMode: input.airGappedMode,
      allowExternalEgress: input.allowExternalEgress,
      coldBootSeconds: input.coldBootSeconds,
      withinBootSla: input.coldBootSeconds < 90,
      manifestHmacSha256: expectedSig,
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: degraded ? 'STAGED_OFFLINE' : 'RECONCILED',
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

  public async listReleases(
    tenantId: string
  ): Promise<ProdEntityRecord<SovereignReleasePayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getRelease(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<SovereignReleasePayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'SOVEREIGN_RELEASE_NOT_FOUND',
        `Sovereign release "${id}" not found`
      );
    }
    if (
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F31',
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

  public async updateRelease(
    tenantId: string,
    id: string,
    input: UpdateSovereignReleaseInput
  ): Promise<ProdEntityRecord<SovereignReleasePayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.getRelease(tenantId, id);
    if (input.status === 'PROMOTED' && !existing.payload.withinBootSla) {
      throw new ProdDomainError(
        400,
        'COLD_BOOT_SLA_BREACHED',
        'Cannot promote sovereign bundle exceeding 90s cold-boot SLA'
      );
    }
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: existing.payload,
      degradedFallback: input.status === 'STAGED_OFFLINE',
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
    });
  }

  public async deleteRelease(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamProgress(tenantId: string, id: string): Promise<string> {
    const rec = await this.getRelease(tenantId, id);
    return formatSseEvent('sovereign.deploy.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      releaseTag: rec.payload.releaseTag,
      withinBootSla: rec.payload.withinBootSla,
      status: rec.status,
      version: rec.version,
      cloudEventType:
        'com.meridian.r12.air_gapped_sovereign_docker_helm_bundle.v1',
      checksum: rec.auditChecksum,
    });
  }
}
