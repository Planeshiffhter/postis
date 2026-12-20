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

export interface RebacTupleMapping {
  scimGroup: string;
  rebacObject: string;
  relation: 'admin' | 'editor' | 'viewer';
}

export interface EnterpriseScimSyncPayload {
  contractVersion: 'contracts.auth.rebac.grpc.v1';
  ownerId: 'OWN-19';
  idpProtocol: 'saml2' | 'oidc';
  idpIssuerUrl: string;
  scimGroupMappings: RebacTupleMapping[];
  propagatedTupleCount: number;
  propagationLatencyMs: number;
  withinPropagationSla: boolean;
  immutableAuditChainSha256: string;
  createdByActorId: string;
}

export interface CreateEnterpriseScimSyncInput {
  idempotencyKey: string;
  idpProtocol: 'saml2' | 'oidc';
  idpIssuerUrl: string;
  scimGroups: string[];
  previousAuditHash?: string;
}

export interface UpdateEnterpriseScimSyncInput {
  expectedVersion: number;
  status: 'SYNCED' | 'ROTATED' | 'SUSPENDED';
  scimGroups?: string[];
}

export function mapScimGroupsToRebacTuples(
  tenantId: string,
  scimGroups: string[]
): RebacTupleMapping[] {
  return scimGroups.map((raw) => {
    const group = raw.trim();
    const lower = group.toLowerCase();
    let relation: 'admin' | 'editor' | 'viewer' = 'viewer';
    if (lower.includes('admin') || lower.includes('owner')) {
      relation = 'admin';
    } else if (lower.includes('editor') || lower.includes('writer')) {
      relation = 'editor';
    }
    return {
      scimGroup: group,
      rebacObject: `organization:${tenantId}`,
      relation,
    };
  });
}

@Injectable()
export class R12F27EnterpriseSsoService {
  private readonly repo: PostisPrismaEntityRepository<EnterpriseScimSyncPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch6PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<EnterpriseScimSyncPayload>(
      'R12-F27',
      'com.meridian.r12.sso_saml_oidc_scim_immutable_audit_log.v1',
      () => db.postisEnterpriseScimSyncF27,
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

  public async createScimSync(
    tenantId: string,
    actorId: string,
    input: CreateEnterpriseScimSyncInput
  ): Promise<ProdEntityRecord<EnterpriseScimSyncPayload>> {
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
        'SSO_SCIM_DEGRADED_FAIL_CLOSED',
        'SCIM-to-ReBAC propagation is paused while identity bridge is degraded'
      );
    }

    if (!input.idpIssuerUrl.startsWith('https://')) {
      throw new ProdDomainError(
        400,
        'INSECURE_IDP_ISSUER',
        'SAML/OIDC IdP issuer URL must use https://'
      );
    }

    const tuples = mapScimGroupsToRebacTuples(tenantId, input.scimGroups);
    const propagationLatencyMs = Math.max(
      1,
      Math.round(performance.now() - start)
    );
    const prevHash = input.previousAuditHash ?? 'GENESIS';
    const immutableAuditChainSha256 = createHash('sha256')
      .update(
        `${prevHash}|${tenantId}|${input.idpProtocol}|${
          input.idpIssuerUrl
        }|${JSON.stringify(tuples)}`
      )
      .digest('hex');

    const payload: EnterpriseScimSyncPayload = {
      contractVersion: 'contracts.auth.rebac.grpc.v1',
      ownerId: 'OWN-19',
      idpProtocol: input.idpProtocol,
      idpIssuerUrl: input.idpIssuerUrl,
      scimGroupMappings: tuples,
      propagatedTupleCount: tuples.length,
      propagationLatencyMs,
      withinPropagationSla: propagationLatencyMs < 50,
      immutableAuditChainSha256,
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: 'SYNCED',
        payload,
        degradedFallback: false,
        latencyMs: propagationLatencyMs,
      });
      return res.record;
    } catch (err) {
      this.circuitBreaker.recordFailure(tenantId);
      throw err;
    }
  }

  public async listScimSyncs(
    tenantId: string
  ): Promise<ProdEntityRecord<EnterpriseScimSyncPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getScimSync(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<EnterpriseScimSyncPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'SCIM_SYNC_NOT_FOUND',
        `Record "${id}" not found`
      );
    }
    if (
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F27',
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

  public async updateScimSync(
    tenantId: string,
    id: string,
    input: UpdateEnterpriseScimSyncInput
  ): Promise<ProdEntityRecord<EnterpriseScimSyncPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    if (this.degradedTenants.has(tenantId)) {
      throw new ProdDomainError(
        503,
        'SSO_SCIM_DEGRADED_FAIL_CLOSED',
        'Cannot mutate SCIM mappings while identity bridge is degraded'
      );
    }
    const existing = await this.repo.getById(tenantId, id);
    if (!existing) {
      throw new ProdDomainError(
        404,
        'SCIM_SYNC_NOT_FOUND',
        `Record "${id}" not found`
      );
    }
    const tuples = input.scimGroups
      ? mapScimGroupsToRebacTuples(tenantId, input.scimGroups)
      : existing.payload.scimGroupMappings;

    const nextChainHash = createHash('sha256')
      .update(
        `${existing.payload.immutableAuditChainSha256}|${
          input.status
        }|${JSON.stringify(tuples)}`
      )
      .digest('hex');

    const updatedPayload: EnterpriseScimSyncPayload = {
      ...existing.payload,
      scimGroupMappings: tuples,
      propagatedTupleCount: tuples.length,
      immutableAuditChainSha256: nextChainHash,
    };

    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: updatedPayload,
      degradedFallback: false,
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
    });
  }

  public async deleteScimSync(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamProgress(tenantId: string, id: string): Promise<string> {
    const rec = await this.getScimSync(tenantId, id);
    return formatSseEvent('enterprise.sso.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      idpProtocol: rec.payload.idpProtocol,
      propagatedTupleCount: rec.payload.propagatedTupleCount,
      auditChainSha256: rec.payload.immutableAuditChainSha256,
      status: rec.status,
      version: rec.version,
      cloudEventType:
        'com.meridian.r12.sso_saml_oidc_scim_immutable_audit_log.v1',
      checksum: rec.auditChecksum,
    });
  }
}
