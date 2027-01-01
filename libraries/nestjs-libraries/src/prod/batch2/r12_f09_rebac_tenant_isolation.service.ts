import { PostisRuntime } from '@gitroom/backend/api/routes/prod-batch1/postis-runtime';
import { z } from 'zod';
import { createHash } from 'crypto';
import { AuthzedGrpc } from './authzed-grpc';
import { Injectable, Optional } from '@nestjs/common';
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
  evaluationEngine: 'R22_AUTHZED_LIVE' | 'STANDALONE_RBAC';
  outboxReplayRequired: boolean;
  createdByActorId: string;
}

export interface CreateRebacCheckInput {
  idempotencyKey: string;
  subject: string;
  relation: 'read' | 'write' | 'approve' | 'admin';
  objectType: string;
  objectId: string;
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
  constructor(
    prisma: PrismaService,
    @Optional() private readonly permissions: AuthzedGrpc = new AuthzedGrpc(),
    @Optional() private readonly runtime?: PostisRuntime
  ) {
    const db = prisma;
    this.repo = new PostisPrismaEntityRepository<RebacCheckPayload>(
      'R12-F09',
      'com.meridian.r12.r22_authzed_rebac_tenant_isolation.v1',
      () => db.postisReliabilityIncidentsF09 as unknown as PrismaModelDelegate,
      () => db.postisTenantQuotaLedger as unknown as PrismaQuotaLedgerDelegate
    );
  }

  onModuleDestroy() {
    this.permissions.close();
  }
  private async decide(
    tenantId: string,
    actorId: string,
    roles: PostisRole[],
    input: CreateRebacCheckInput
  ) {
    const { objectType, objectId, relation } = input;
    const scope = createHash('sha256')
      .update(
        JSON.stringify([
          tenantId,
          actorId,
          roles.slice().sort(),
          objectType,
          objectId,
          relation,
        ])
      )
      .digest('hex');
    // Standalone policy is opt-in and never used as an outage fallback.
    if (process.env.POSTIS_REBAC_MODE === 'standalone') {
      try {
        const policy = z
          .array(
            z
              .object({
                tenantId: z.string().min(1),
                objectType: z.string().min(1),
                objectId: z.string().min(1),
                role: z.enum(['viewer', 'editor', 'admin', 'owner']),
                relation: z.enum(['read', 'write', 'approve', 'admin']),
              })
              .strict()
          )
          .parse(JSON.parse(process.env.POSTIS_REBAC_POLICY ?? ''));
        const allowed = policy.some(
          (rule) =>
            rule.tenantId === tenantId &&
            rule.objectType === objectType &&
            rule.objectId === objectId &&
            rule.relation === relation &&
            roles.includes(rule.role)
        );
        return {
          allowed,
          zedToken: '',
          evaluationEngine: 'STANDALONE_RBAC' as const,
        };
      } catch {
        throw new ProdDomainError(
          503,
          'POLICY_UNAVAILABLE',
          'Standalone policy unavailable'
        );
      }
    }
    // Cache denials only. Every grant, including a replay, requires a live check.
    const evaluationEngine = 'R22_AUTHZED_LIVE' as const;
    try {
      const denied =
        relation === 'read' ? await this.runtime?.deniedRead(scope) : null;
      if (denied) return { allowed: false, zedToken: denied, evaluationEngine };
      const decision = await this.permissions.check(tenantId, input);
      if (!decision.allowed && relation === 'read')
        await this.runtime?.deniedRead(scope, decision.zedToken);
      return { ...decision, evaluationEngine };
    } catch (e) {
      await this.runtime?.permissionFailure(tenantId).catch(() => undefined);
      if (e instanceof ProdDomainError) throw e;
      throw new ProdDomainError(
        503,
        'POLICY_UNAVAILABLE',
        'Permission checks unavailable'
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
    checkedAt: string;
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
    const { allowed, zedToken, evaluationEngine } = await this.decide(
      tenantId,
      actorId,
      actorRoles,
      input
    );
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
        evaluationEngine,
        outboxReplayRequired: false,
        createdByActorId: actorId,
      },
      degradedFallback: false,
      latencyMs: measuredLatencyMs,
      quotaCost: 1,
    });
    const prior = decision.record.payload;
    if (
      prior.evaluationEngine !== evaluationEngine ||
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
    // Replayed records retain their signed historical proof. Never use that
    // proof as a fresh grant without the current, fully consistent decision.
    return { ...decision, checkedAt: zedToken };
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
