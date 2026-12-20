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
import { Batch3PrismaClientLike } from './r12_f11_telemetry_slo.service';

export interface CiQualitySnapshotPayload {
  contractVersion: 'internal.core.v1';
  ownerId: 'R12';
  pipelineRunId: string;
  branchName: string;
  baselineSchemaHash: string;
  currentSchemaHash: string;
  schemaDriftDetected: boolean;
  idorFuzzCasesRun: number;
  idorViolations: number;
  loadP95Ms: number;
  pipelineRuntimeMs: number;
  withinRuntimeSla: boolean;
  createdByActorId: string;
}

export interface CreateCiQualitySnapshotInput {
  idempotencyKey: string;
  pipelineRunId: string;
  branchName: string;
  baselineSchemaHash: string;
  currentOpenApiSchema: string;
  idorFuzzCasesRun: number;
  idorViolations: number;
  loadP95Ms: number;
  pipelineRuntimeMs: number;
}

export interface UpdateCiQualitySnapshotInput {
  expectedVersion: number;
  status: 'PASSED' | 'FAILED' | 'DRIFT_DETECTED' | 'WAIVED';
}

export function computeOpenApiSchemaHash(schemaText: string): string {
  return createHash('sha256').update(schemaText).digest('hex');
}

@Injectable()
export class R12F15CiQualitySuiteService {
  private readonly repo: PostisPrismaEntityRepository<CiQualitySnapshotPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch3PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<CiQualitySnapshotPayload>(
      'R12-F15',
      'com.meridian.r12.automated_contract_load_regression_ci_suite.v1',
      () => db.postisCiQualitySnapshotsF15,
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

  public async recordQualitySnapshot(
    tenantId: string,
    actorId: string,
    input: CreateCiQualitySnapshotInput
  ): Promise<ProdEntityRecord<CiQualitySnapshotPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const startedAt = performance.now();

    const currentSchemaHash = computeOpenApiSchemaHash(
      input.currentOpenApiSchema
    );
    const schemaDriftDetected = currentSchemaHash !== input.baselineSchemaHash;
    const withinRuntimeSla = input.pipelineRuntimeMs < 480_000;

    let status = 'PASSED';
    if (input.idorViolations > 0 || !withinRuntimeSla) {
      status = 'FAILED';
    } else if (schemaDriftDetected) {
      status = 'DRIFT_DETECTED';
    }

    const payload: CiQualitySnapshotPayload = {
      contractVersion: 'internal.core.v1',
      ownerId: 'R12',
      pipelineRunId: input.pipelineRunId,
      branchName: input.branchName,
      baselineSchemaHash: input.baselineSchemaHash,
      currentSchemaHash,
      schemaDriftDetected,
      idorFuzzCasesRun: input.idorFuzzCasesRun,
      idorViolations: input.idorViolations,
      loadP95Ms: input.loadP95Ms,
      pipelineRuntimeMs: input.pipelineRuntimeMs,
      withinRuntimeSla,
      createdByActorId: actorId,
    };

    const res = await this.repo.createIdempotent({
      tenantId,
      idempotencyKey: input.idempotencyKey,
      status,
      payload,
      degradedFallback: this.isTenantDegraded(tenantId),
      latencyMs: Math.max(0, Math.round(performance.now() - startedAt)),
      quotaCost: 1,
    });
    return res.record;
  }

  public async listQualitySnapshots(
    tenantId: string
  ): Promise<ProdEntityRecord<CiQualitySnapshotPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getQualitySnapshot(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<CiQualitySnapshotPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'CI_SNAPSHOT_NOT_FOUND',
        `Record "${id}" not found`
      );
    }
    return rec;
  }

  public async updateQualitySnapshot(
    tenantId: string,
    id: string,
    input: UpdateCiQualitySnapshotInput
  ): Promise<ProdEntityRecord<CiQualitySnapshotPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const startedAt = performance.now();
    const existing = await this.repo.getById(tenantId, id);
    if (!existing) {
      throw new ProdDomainError(
        404,
        'CI_SNAPSHOT_NOT_FOUND',
        `Record "${id}" not found`
      );
    }
    if (
      existing.version === 1 &&
      !verifyAuditHmac(
        existing.auditChecksum,
        'R12-F15',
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

    if (
      input.status === 'PASSED' &&
      (existing.payload.idorViolations > 0 ||
        existing.payload.schemaDriftDetected)
    ) {
      throw new ProdDomainError(
        400,
        'CI_GATE_BLOCKED_BY_VIOLATIONS',
        'Cannot mark CI snapshot PASSED while IDOR violations or OpenAPI schema drift remain unresolved'
      );
    }

    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: existing.payload,
      degradedFallback: this.isTenantDegraded(tenantId),
      latencyMs: Math.max(0, Math.round(performance.now() - startedAt)),
    });
  }

  public async deleteQualitySnapshot(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamProgress(tenantId: string, id: string): Promise<string> {
    const record = await this.repo.getById(tenantId, id);
    if (!record) {
      throw new ProdDomainError(
        404,
        'CI_SNAPSHOT_NOT_FOUND',
        `Record "${id}" not found`
      );
    }
    return formatSseEvent('ci.quality.progress', {
      id: record.id,
      tenantId: record.tenantId,
      pipelineRunId: record.payload.pipelineRunId,
      status: record.status,
      schemaDriftDetected: record.payload.schemaDriftDetected,
      idorViolations: record.payload.idorViolations,
      version: record.version,
      cloudEventType:
        'com.meridian.r12.automated_contract_load_regression_ci_suite.v1',
      checksum: record.auditChecksum,
    });
  }
}
