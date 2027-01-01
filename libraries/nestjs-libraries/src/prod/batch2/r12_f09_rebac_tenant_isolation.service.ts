import { createHash } from 'crypto';
import { Injectable } from '@nestjs/common';
import { performance } from 'perf_hooks';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { PostisRole } from '@gitroom/nestjs-libraries/security/postis-auth-guard';
import {
  PostisPrismaEntityRepository,
  ProdDomainError,
  ProdEntityRecord,
} from '../batch1/batch1.repository';
import type {
  PrismaModelDelegate,
  PrismaQuotaLedgerDelegate,
} from '../batch1/batch1.repository';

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
  constructor(prisma: PrismaService) {
    const db = prisma;
    this.repo = new PostisPrismaEntityRepository<RebacCheckPayload>(
      'R12-F09',
      'com.meridian.r12.r22_authzed_rebac_tenant_isolation.v1',
      () => db.postisReliabilityIncidentsF09 as unknown as PrismaModelDelegate,
      () => db.postisTenantQuotaLedger as unknown as PrismaQuotaLedgerDelegate
    );
  }

  private async check(tenantId: string, input: CreateRebacCheckInput) {
    const url = process.env.POSTIS_AUTHZED_URL,
      key = process.env.POSTIS_AUTHZED_TOKEN;
    if (!/^[a-z][a-z0-9_]{1,62}$/.test(input.objectType))
      throw new ProdDomainError(400, 'INVALID_TYPE', 'Invalid object type');
    const scoped = (id: string) =>
      createHash('sha256')
        .update(JSON.stringify([tenantId, id]))
        .digest('hex');
    try {
      if (!url?.startsWith('https://') || !key) throw new Error();
      const r = await fetch(new URL('/v1/permissions/check', url), {
        method: 'POST',
        redirect: 'error',
        headers: {
          Authorization: 'Bearer ' + key,
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(1500),
        body: JSON.stringify({
          consistency: { fullyConsistent: true },
          resource: {
            objectType: input.objectType,
            objectId: scoped(input.objectId),
          },
          permission: input.relation,
          subject: {
            object: { objectType: 'user', objectId: scoped(input.subject) },
          },
        }),
      });
      if (!r.ok) throw new Error();
      const data = await r.json();
      const zedToken: unknown = data?.checkedAt?.token;
      if (
        typeof zedToken !== 'string' ||
        !zedToken.trim() ||
        ![
          'PERMISSIONSHIP_HAS_PERMISSION',
          'PERMISSIONSHIP_NO_PERMISSION',
        ].includes(data?.permissionship)
      )
        throw new Error();
      return {
        allowed: data.permissionship === 'PERMISSIONSHIP_HAS_PERMISSION',
        zedToken,
      };
    } catch {
      throw new ProdDomainError(
        503,
        'AUTHZED_UNAVAILABLE',
        'Permission could not be verified'
      );
    }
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
    const started = performance.now();

    const required = RELATION_REQUIRED_ROLE[input.relation];
    const maxActorLevel =
      actorRoles.length > 0
        ? Math.max(...actorRoles.map((r) => ROLE_LEVEL[r] ?? 0))
        : 0;

    if (input.subject !== actorId || maxActorLevel < ROLE_LEVEL[required])
      throw new ProdDomainError(
        403,
        'SUBJECT_DENIED',
        'Only authorized self checks are permitted'
      );
    const { allowed, zedToken } = await this.check(tenantId, input);
    const measuredLatencyMs = Math.max(
      1,
      Math.round(performance.now() - started)
    );

    const decision = await this.repo.createIdempotent({
      tenantId,
      idempotencyKey: createHash('sha256')
        .update(JSON.stringify([actorId, input.idempotencyKey.trim()]))
        .digest('hex'),
      status: allowed ? 'VERIFIED' : 'DENIED',
      payload: {
        subject: input.subject.trim(),
        relation: input.relation,
        objectType: input.objectType.trim(),
        objectId: input.objectId.trim(),
        zedToken,
        allowed,
        evaluationEngine: 'R22_AUTHZED_LIVE',
        outboxReplayRequired: false,
        createdByActorId: actorId,
      },
      degradedFallback: false,
      latencyMs: measuredLatencyMs,
      quotaCost: 1,
    });
    const prior = decision.record.payload;
    if (
      prior.allowed !== allowed ||
      prior.objectType !== input.objectType ||
      prior.objectId !== input.objectId ||
      prior.relation !== input.relation ||
      prior.subject !== actorId ||
      decision.record.status === 'REVOKED'
    )
      throw new ProdDomainError(
        409,
        'STALE_DECISION',
        'Repeat the check with a fresh key'
      );
    return decision;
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

  public async updateRebacCheck(
    tenantId: string,
    id: string,
    input: UpdateRebacCheckInput
  ): Promise<ProdEntityRecord<RebacCheckPayload>> {
    const started = performance.now();
    if (input.status !== 'REVOKED')
      throw new ProdDomainError(
        403,
        'INVALID_GRANT',
        'Access cannot be granted through status updates'
      );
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
      payload: { ...existing.payload, allowed: false },
      degradedFallback: false,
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
