import { Injectable } from '@nestjs/common';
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

export interface Batch5PrismaClientLike {
  postisPerfBenchmarkRunsF21: PrismaModelDelegate;
  postisCollabCrdtSnapshotsF22: PrismaModelDelegate;
  postisReportSchedulesF23: PrismaModelDelegate;
  postisDocumentExportJobsF24: PrismaModelDelegate;
  postisExperimentAssignmentsF25: PrismaModelDelegate;
  postisTenantQuotaLedger: PrismaQuotaLedgerDelegate;
}

export interface EdgePerfBenchmarkPayload {
  contractVersion: 'internal.core.v1';
  ownerId: 'R12';
  routeKey: string;
  baselineP95Ms: number;
  optimizedP95Ms: number;
  reductionPct: number;
  meets40PctReductionSla: boolean;
  singleflightCoalescedCount: number;
  cacheHitRatio: number;
  createdByActorId: string;
}

export interface CreateEdgePerfBenchmarkInput {
  idempotencyKey: string;
  routeKey: string;
  baselineP95Ms: number;
  optimizedP95Ms: number;
  singleflightCoalescedCount: number;
  cacheHitRatio: number;
}

export interface UpdateEdgePerfBenchmarkInput {
  expectedVersion: number;
  status: 'SLA_PASSED' | 'SLA_BREACHED' | 'PROMOTED';
}

@Injectable()
export class R12F21EdgePerfService {
  private readonly repo: PostisPrismaEntityRepository<EdgePerfBenchmarkPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch5PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<EdgePerfBenchmarkPayload>(
      'R12-F21',
      'com.meridian.r12.edge_caching_streaming_latency_optimization.v1',
      () => db.postisPerfBenchmarkRunsF21,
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

  public async recordBenchmark(
    tenantId: string,
    actorId: string,
    input: CreateEdgePerfBenchmarkInput
  ): Promise<ProdEntityRecord<EdgePerfBenchmarkPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const startedAt = performance.now();

    const reductionPct = Number(
      (
        ((input.baselineP95Ms - input.optimizedP95Ms) /
          Math.max(1, input.baselineP95Ms)) *
        100
      ).toFixed(2)
    );
    const meets40PctReductionSla = reductionPct >= 40;
    const status = meets40PctReductionSla ? 'SLA_PASSED' : 'SLA_BREACHED';

    const payload: EdgePerfBenchmarkPayload = {
      contractVersion: 'internal.core.v1',
      ownerId: 'R12',
      routeKey: input.routeKey,
      baselineP95Ms: input.baselineP95Ms,
      optimizedP95Ms: input.optimizedP95Ms,
      reductionPct,
      meets40PctReductionSla,
      singleflightCoalescedCount: input.singleflightCoalescedCount,
      cacheHitRatio: input.cacheHitRatio,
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

  public async listBenchmarks(
    tenantId: string
  ): Promise<ProdEntityRecord<EdgePerfBenchmarkPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getBenchmark(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<EdgePerfBenchmarkPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'PERF_BENCHMARK_NOT_FOUND',
        `Performance benchmark "${id}" not found`
      );
    }
    return rec;
  }

  public async updateBenchmark(
    tenantId: string,
    id: string,
    input: UpdateEdgePerfBenchmarkInput
  ): Promise<ProdEntityRecord<EdgePerfBenchmarkPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const startedAt = performance.now();
    const existing = await this.getBenchmark(tenantId, id);
    if (
      existing.version === 1 &&
      !verifyAuditHmac(
        existing.auditChecksum,
        'R12-F21',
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
      input.status === 'PROMOTED' &&
      !existing.payload.meets40PctReductionSla
    ) {
      throw new ProdDomainError(
        400,
        'EDGE_PERF_SLA_NOT_MET',
        'Cannot promote edge caching config that fails the 40% P95 latency reduction SLA'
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

  public async deleteBenchmark(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamProgress(tenantId: string, id: string): Promise<string> {
    const rec = await this.getBenchmark(tenantId, id);
    return formatSseEvent('edge.perf.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      routeKey: rec.payload.routeKey,
      reductionPct: rec.payload.reductionPct,
      status: rec.status,
      version: rec.version,
      cloudEventType:
        'com.meridian.r12.edge_caching_streaming_latency_optimization.v1',
      checksum: rec.auditChecksum,
    });
  }
}
