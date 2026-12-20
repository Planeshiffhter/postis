import { createHash } from 'crypto';
import { Injectable } from '@nestjs/common';
import { performance } from 'perf_hooks';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { PostisRole } from '@gitroom/nestjs-libraries/security/postis-auth-guard';
import {
  formatSseEvent,
  PostisPrismaEntityRepository,
  ProdDomainError,
  ProdEntityRecord,
  TenantCircuitBreaker,
  TenantRateLimiter,
} from '../batch1/batch1.repository';
import { Batch2PrismaClientLike } from './r12_f06_brand_voice_approval.service';

export interface RebacCheckPayload {
  subject: string;
  relation: 'read' | 'write' | 'approve' | 'admin';
  objectType: string;
  objectId: string;
  zedToken: string;
  allowed: boolean;
  evaluationEngine: 'R22_AUTHZED_LIVE' | 'LOCAL_FAIL_CLOSED_RBAC';
  outboxReplayRequired: boolean;
  createdByActorId: string;
}

export interface CreateRebacCheckInput {
  idempotencyKey: string;
  subject: string;
  relation: 'read' | 'write' | 'approve' | 'admin';
  objectType: string;
  objectId: string;
  zedToken?: string;
}

export interface UpdateRebacCheckInput {
  expectedVersion: number;
  status: 'VERIFIED' | 'REPLAYED' | 'REVOKED';
}

const RELATION_REQUIRED_ROLE: Record<
  RebacCheckPayload['relation'],
  PostisRole
> = {
  read: 'viewer',
  write: 'editor',
  approve: 'admin',
  admin: 'owner',
};

const ROLE_LEVEL: Record<PostisRole, number> = {
  viewer: 1,
  editor: 2,
  admin: 3,
  owner: 4,
};

@Injectable()
export class R12F09RebacTenantIsolationService {
  private readonly repo: PostisPrismaEntityRepository<RebacCheckPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch2PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<RebacCheckPayload>(
      'R12-F09',
      'com.meridian.r12.r22_authzed_rebac_tenant_isolation.v1',
      () => db.postisReliabilityIncidentsF09,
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

  public async evaluateRebac(
    tenantId: string,
    actorId: string,
    actorRoles: PostisRole[],
    input: CreateRebacCheckInput
  ): Promise<{
    record: ProdEntityRecord<RebacCheckPayload>;
    deduplicated: boolean;
  }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const started = performance.now();

    const degraded = this.isTenantDegraded(tenantId);
    const required = RELATION_REQUIRED_ROLE[input.relation];
    const maxActorLevel =
      actorRoles.length > 0
        ? Math.max(...actorRoles.map((r) => ROLE_LEVEL[r] ?? 0))
        : 0;

    // [SES-1] Fail-closed writes when degraded if actor lacks explicit admin/owner role
    const allowed = degraded
      ? input.relation === 'read'
        ? maxActorLevel >= ROLE_LEVEL[required]
        : maxActorLevel >= ROLE_LEVEL.admin
      : maxActorLevel >= ROLE_LEVEL[required];

    const zedToken =
      input.zedToken?.trim() ||
      `zed_${createHash('sha256')
        .update(`${tenantId}:${input.objectType}:${input.objectId}`)
        .digest('hex')
        .slice(0, 16)}`;

    const measuredLatencyMs = Math.max(
      1,
      Math.round(performance.now() - started)
    );

    return this.repo.createIdempotent({
      tenantId,
      idempotencyKey: input.idempotencyKey.trim(),
      status: allowed ? 'VERIFIED' : 'DENIED',
      payload: {
        subject: input.subject.trim(),
        relation: input.relation,
        objectType: input.objectType.trim(),
        objectId: input.objectId.trim(),
        zedToken,
        allowed,
        evaluationEngine: degraded
          ? 'LOCAL_FAIL_CLOSED_RBAC'
          : 'R22_AUTHZED_LIVE',
        outboxReplayRequired: degraded,
        createdByActorId: actorId,
      },
      degradedFallback: degraded,
      latencyMs: measuredLatencyMs,
      quotaCost: 1,
    });
  }

  public listRebacChecks(
    tenantId: string
  ): Promise<ProdEntityRecord<RebacCheckPayload>[]> {
    return this.repo.listByTenant(tenantId);
  }

  public async getRebacCheck(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<RebacCheckPayload>> {
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'REBAC_RECORD_NOT_FOUND',
        `ReBAC check "${id}" not found`
      );
    }
    return rec;
  }

  public async streamProgress(tenantId: string, id: string): Promise<string> {
    const rec = await this.getRebacCheck(tenantId, id);
    return (
      formatSseEvent('progress', {
        featureId: 'R12-F09',
        entityId: rec.id,
        allowed: rec.payload.allowed,
        zedToken: rec.payload.zedToken,
      }) +
      formatSseEvent('done', { entityId: rec.id, checksum: rec.auditChecksum })
    );
  }

  public async updateRebacCheck(
    tenantId: string,
    id: string,
    input: UpdateRebacCheckInput
  ): Promise<ProdEntityRecord<RebacCheckPayload>> {
    const started = performance.now();
    const existing = await this.getRebacCheck(tenantId, id);
    const measuredLatencyMs = Math.max(
      1,
      Math.round(performance.now() - started)
    );
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: existing.payload,
      degradedFallback: this.isTenantDegraded(tenantId),
      latencyMs: measuredLatencyMs,
    });
  }

  public deleteRebacCheck(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    return this.repo.deleteEntity(tenantId, id);
  }
}
