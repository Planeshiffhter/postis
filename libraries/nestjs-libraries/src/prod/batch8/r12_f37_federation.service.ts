import { createHmac, timingSafeEqual } from 'node:crypto';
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
import { Batch8PrismaClientLike } from './r12_f36_geo_replication.service';

export interface FederationLinkPayload {
  contractVersion: 'internal.core.v1';
  ownerId: 'R12';
  peerTenantId: string;
  negotiatedCapabilities: string[];
  handshakeLatencyMs: number;
  withinHandshakeSla: boolean;
  handshakeSignatureHex: string;
  createdByActorId: string;
}

export interface CreateFederationLinkInput {
  idempotencyKey: string;
  peerTenantId: string;
  requestedCapabilities: string[];
  peerCapabilities: string[];
  handshakeSignatureHex?: string;
}

export interface UpdateFederationLinkInput {
  expectedVersion: number;
  status: 'NEGOTIATED' | 'SUSPENDED' | 'REVOKED';
}

export function signFederationHandshake(
  tenantId: string,
  peerTenantId: string,
  capabilities: string[]
): string {
  const secret = getValidatedSigningSecret();
  return createHmac('sha256', secret)
    .update(
      `${tenantId}|${peerTenantId}|${capabilities.slice().sort().join(',')}`
    )
    .digest('hex');
}

export function verifyFederationHandshake(
  tenantId: string,
  peerTenantId: string,
  capabilities: string[],
  providedHex: string
): boolean {
  const expected = signFederationHandshake(
    tenantId,
    peerTenantId,
    capabilities
  );
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(providedHex, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

@Injectable()
export class R12F37FederationService {
  private readonly repo: PostisPrismaEntityRepository<FederationLinkPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch8PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<FederationLinkPayload>(
      'R12-F37',
      'com.meridian.r12.cross_org_federated_sharing_data_marketplace.v1',
      () => db.postisEcosystemFederationLinksF37,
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

  public async createLink(
    tenantId: string,
    actorId: string,
    input: CreateFederationLinkInput
  ): Promise<ProdEntityRecord<FederationLinkPayload>> {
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
        'FEDERATION_DEGRADED_FAIL_CLOSED',
        'Cross-org federation links cannot be negotiated while degraded'
      );
    }

    if (input.peerTenantId === tenantId) {
      throw new ProdDomainError(
        400,
        'SELF_FEDERATION_FORBIDDEN',
        'Cannot establish a cross-org federation link with the same tenant'
      );
    }

    const peerSet = new Set(input.peerCapabilities);
    const negotiated = input.requestedCapabilities.filter((c) =>
      peerSet.has(c)
    );
    if (negotiated.length === 0) {
      throw new ProdDomainError(
        400,
        'NO_COMMON_CAPABILITIES',
        'Capability handshake failed: zero intersecting capabilities'
      );
    }

    const expectedSig = signFederationHandshake(
      tenantId,
      input.peerTenantId,
      negotiated
    );
    if (
      input.handshakeSignatureHex &&
      !verifyFederationHandshake(
        tenantId,
        input.peerTenantId,
        negotiated,
        input.handshakeSignatureHex
      )
    ) {
      throw new ProdDomainError(
        400,
        'HANDSHAKE_SIGNATURE_INVALID',
        'Federation handshake HMAC-SHA256 verification failed'
      );
    }

    const handshakeLatencyMs = Math.max(
      1,
      Math.round(performance.now() - start)
    );
    const payload: FederationLinkPayload = {
      contractVersion: 'internal.core.v1',
      ownerId: 'R12',
      peerTenantId: input.peerTenantId,
      negotiatedCapabilities: negotiated,
      handshakeLatencyMs,
      withinHandshakeSla: handshakeLatencyMs < 50,
      handshakeSignatureHex: expectedSig,
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: 'NEGOTIATED',
        payload,
        degradedFallback: false,
        latencyMs: handshakeLatencyMs,
      });
      return res.record;
    } catch (err) {
      this.circuitBreaker.recordFailure(tenantId);
      throw err;
    }
  }

  public async listLinks(
    tenantId: string
  ): Promise<ProdEntityRecord<FederationLinkPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getLink(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<FederationLinkPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'FEDERATION_LINK_NOT_FOUND',
        `Federation link "${id}" not found`
      );
    }
    if (
      rec.version === 1 &&
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F37',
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

  public async updateLink(
    tenantId: string,
    id: string,
    input: UpdateFederationLinkInput
  ): Promise<ProdEntityRecord<FederationLinkPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.getLink(tenantId, id);
    if (existing.status === 'REVOKED' && input.status === 'NEGOTIATED') {
      throw new ProdDomainError(
        409,
        'REVOKED_LINK_IMMUTABLE',
        'Cannot re-activate a revoked federation link'
      );
    }
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: existing.payload,
      degradedFallback: false,
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
    });
  }

  public async deleteLink(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamProgress(tenantId: string, id: string): Promise<string> {
    const rec = await this.getLink(tenantId, id);
    return formatSseEvent('federation.link.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      peerTenantId: rec.payload.peerTenantId,
      negotiatedCount: rec.payload.negotiatedCapabilities.length,
      status: rec.status,
      version: rec.version,
      cloudEventType:
        'com.meridian.r12.cross_org_federated_sharing_data_marketplace.v1',
      checksum: rec.auditChecksum,
    });
  }
}
