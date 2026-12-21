import { Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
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
import { Batch5PrismaClientLike } from './r12_f21_edge_perf.service';

export interface FeatureFlagAssignmentPayload {
  contractVersion: 'contracts.telemetry.otel.v1';
  ownerId: 'OWN-14';
  flagKey: string;
  subjectId: string;
  rolloutPercentage: number;
  killSwitchEnabled: boolean;
  stickyBucket: number;
  assignedVariant: 'treatment' | 'control';
  evalDurationMs: number;
  withinEvalSla: boolean;
  createdByActorId: string;
}

export interface CreateFeatureFlagAssignmentInput {
  idempotencyKey: string;
  flagKey: string;
  subjectId: string;
  rolloutPercentage: number;
  killSwitchEnabled?: boolean;
}

export interface UpdateFeatureFlagAssignmentInput {
  expectedVersion: number;
  status: 'EVALUATED' | 'OVERRIDDEN' | 'KILLED';
  rolloutPercentage?: number;
  killSwitchEnabled?: boolean;
}

export function computeStickyBucket(
  tenantId: string,
  flagKey: string,
  subjectId: string
): number {
  const digest = createHash('sha256')
    .update(`${tenantId}:${flagKey}:${subjectId}`)
    .digest();
  return digest.readUInt32BE(0) % 100;
}

@Injectable()
export class R12F25FeatureFlagsService {
  private readonly repo: PostisPrismaEntityRepository<FeatureFlagAssignmentPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch5PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<FeatureFlagAssignmentPayload>(
      'R12-F25',
      'com.meridian.r12.r16_feature_flags_controlled_rollout_sdk.v1',
      () => db.postisExperimentAssignmentsF25,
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

  public async evaluateFlag(
    tenantId: string,
    actorId: string,
    input: CreateFeatureFlagAssignmentInput
  ): Promise<ProdEntityRecord<FeatureFlagAssignmentPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const startedAt = performance.now();

    const killSwitchEnabled =
      input.killSwitchEnabled ?? this.isTenantDegraded(tenantId);
    const stickyBucket = computeStickyBucket(
      tenantId,
      input.flagKey,
      input.subjectId
    );
    const assignedVariant: 'treatment' | 'control' =
      !killSwitchEnabled && stickyBucket < input.rolloutPercentage
        ? 'treatment'
        : 'control';
    const evalDurationMs = Number((performance.now() - startedAt).toFixed(3));

    const payload: FeatureFlagAssignmentPayload = {
      contractVersion: 'contracts.telemetry.otel.v1',
      ownerId: 'OWN-14',
      flagKey: input.flagKey,
      subjectId: input.subjectId,
      rolloutPercentage: input.rolloutPercentage,
      killSwitchEnabled,
      stickyBucket,
      assignedVariant,
      evalDurationMs,
      withinEvalSla: evalDurationMs < 2,
      createdByActorId: actorId,
    };

    const res = await this.repo.createIdempotent({
      tenantId,
      idempotencyKey: input.idempotencyKey,
      status: killSwitchEnabled ? 'KILLED' : 'EVALUATED',
      payload,
      degradedFallback: this.isTenantDegraded(tenantId),
      latencyMs: Math.max(0, Math.round(evalDurationMs)),
      quotaCost: 1,
    });
    return res.record;
  }

  public async listAssignments(
    tenantId: string
  ): Promise<ProdEntityRecord<FeatureFlagAssignmentPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getAssignment(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<FeatureFlagAssignmentPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'FEATURE_FLAG_ASSIGNMENT_NOT_FOUND',
        `Feature flag assignment "${id}" not found`
      );
    }
    return rec;
  }

  public async updateAssignment(
    tenantId: string,
    id: string,
    input: UpdateFeatureFlagAssignmentInput
  ): Promise<ProdEntityRecord<FeatureFlagAssignmentPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const startedAt = performance.now();
    const existing = await this.getAssignment(tenantId, id);
    if (
      existing.version === 1 &&
      !verifyAuditHmac(
        existing.auditChecksum,
        'R12-F25',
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

    const nextRollout =
      input.rolloutPercentage ?? existing.payload.rolloutPercentage;
    const nextKill =
      input.killSwitchEnabled ??
      (input.status === 'KILLED' ? true : existing.payload.killSwitchEnabled);
    const nextVariant: 'treatment' | 'control' =
      !nextKill && existing.payload.stickyBucket < nextRollout
        ? 'treatment'
        : 'control';

    const nextPayload: FeatureFlagAssignmentPayload = {
      ...existing.payload,
      rolloutPercentage: nextRollout,
      killSwitchEnabled: nextKill,
      assignedVariant: nextVariant,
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

  public async deleteAssignment(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamProgress(tenantId: string, id: string): Promise<string> {
    const rec = await this.getAssignment(tenantId, id);
    return formatSseEvent('feature.flag.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      flagKey: rec.payload.flagKey,
      assignedVariant: rec.payload.assignedVariant,
      status: rec.status,
      version: rec.version,
      cloudEventType:
        'com.meridian.r12.r16_feature_flags_controlled_rollout_sdk.v1',
      checksum: rec.auditChecksum,
    });
  }
}
