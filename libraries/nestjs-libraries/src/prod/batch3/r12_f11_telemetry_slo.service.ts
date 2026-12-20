import { Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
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

export interface Batch3PrismaClientLike {
  postisTelemetrySloWindowsF11: PrismaModelDelegate;
  postisMcpToolInvocationsF12: PrismaModelDelegate;
  postisCloudeventsOutboxF13: PrismaModelDelegate;
  postisSearchSyncCheckpointsF14: PrismaModelDelegate;
  postisCiQualitySnapshotsF15: PrismaModelDelegate;
  postisTenantQuotaLedger: PrismaQuotaLedgerDelegate;
}

export type TelemetrySamplingReason =
  | 'TAIL_ERROR'
  | 'TAIL_HIGH_LATENCY'
  | 'TAIL_COST_ANOMALY'
  | 'HEAD_SAMPLED'
  | 'HEAD_DROPPED';

export interface TelemetrySloPayload {
  contractVersion: 'contracts.telemetry.otel.v1';
  ownerId: 'OWN-14';
  serviceName: string;
  traceId: string;
  spanName: string;
  latencyMs: number;
  latencyThresholdMs: number;
  hasError: boolean;
  errorCode?: string;
  costUsd: number;
  costAnomalyThresholdUsd: number;
  cpuOverheadPct: number;
  withinCpuSla: boolean;
  headSampleRate: number;
  sampled: boolean;
  samplingReason: TelemetrySamplingReason;
  usageUnits: number;
  createdByActorId: string;
}

export interface CreateTelemetrySloInput {
  idempotencyKey: string;
  serviceName: string;
  traceId: string;
  spanName: string;
  latencyMs: number;
  latencyThresholdMs?: number;
  hasError: boolean;
  errorCode?: string;
  costUsd: number;
  costAnomalyThresholdUsd?: number;
  cpuOverheadPct: number;
  headSampleRate?: number;
  usageUnits: number;
}

export interface UpdateTelemetrySloInput {
  expectedVersion: number;
  status: 'RECORDED' | 'ALERTED' | 'ACKNOWLEDGED';
  errorCode?: string;
}

function evaluateAdaptiveSampling(input: {
  traceId: string;
  hasError: boolean;
  latencyMs: number;
  latencyThresholdMs: number;
  costUsd: number;
  costAnomalyThresholdUsd: number;
  headSampleRate: number;
}): { sampled: boolean; samplingReason: TelemetrySamplingReason } {
  if (input.hasError) {
    return { sampled: true, samplingReason: 'TAIL_ERROR' };
  }
  if (input.latencyMs >= input.latencyThresholdMs) {
    return { sampled: true, samplingReason: 'TAIL_HIGH_LATENCY' };
  }
  if (input.costUsd >= input.costAnomalyThresholdUsd) {
    return { sampled: true, samplingReason: 'TAIL_COST_ANOMALY' };
  }
  const digest = createHash('sha256').update(input.traceId).digest();
  const bucket = digest.readUInt32BE(0) / 0xffffffff;
  if (bucket <= input.headSampleRate) {
    return { sampled: true, samplingReason: 'HEAD_SAMPLED' };
  }
  return { sampled: false, samplingReason: 'HEAD_DROPPED' };
}

@Injectable()
export class R12F11TelemetrySloService {
  private readonly repo: PostisPrismaEntityRepository<TelemetrySloPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch3PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<TelemetrySloPayload>(
      'R12-F11',
      'com.meridian.r12.r07_telemetry_error_usage_metering_hook.v1',
      () => db.postisTelemetrySloWindowsF11,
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

  public async recordTelemetryWindow(
    tenantId: string,
    actorId: string,
    input: CreateTelemetrySloInput
  ): Promise<ProdEntityRecord<TelemetrySloPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const startedAt = performance.now();
    const latencyThresholdMs = input.latencyThresholdMs ?? 500;
    const costAnomalyThresholdUsd = input.costAnomalyThresholdUsd ?? 1.0;
    const headSampleRate = input.headSampleRate ?? 0.1;
    const decision = evaluateAdaptiveSampling({
      traceId: input.traceId,
      hasError: input.hasError,
      latencyMs: input.latencyMs,
      latencyThresholdMs,
      costUsd: input.costUsd,
      costAnomalyThresholdUsd,
      headSampleRate,
    });

    const withinCpuSla = input.cpuOverheadPct < 1.5;
    const degraded = this.isTenantDegraded(tenantId);
    const status =
      decision.samplingReason === 'TAIL_ERROR' ||
      decision.samplingReason === 'TAIL_COST_ANOMALY' ||
      !withinCpuSla
        ? 'ALERTED'
        : 'RECORDED';

    const payload: TelemetrySloPayload = {
      contractVersion: 'contracts.telemetry.otel.v1',
      ownerId: 'OWN-14',
      serviceName: input.serviceName,
      traceId: input.traceId,
      spanName: input.spanName,
      latencyMs: input.latencyMs,
      latencyThresholdMs,
      hasError: input.hasError,
      errorCode: input.errorCode,
      costUsd: input.costUsd,
      costAnomalyThresholdUsd,
      cpuOverheadPct: input.cpuOverheadPct,
      withinCpuSla,
      headSampleRate,
      sampled: decision.sampled,
      samplingReason: decision.samplingReason,
      usageUnits: input.usageUnits,
      createdByActorId: actorId,
    };

    const measuredLatencyMs = Math.max(
      0,
      Math.round(performance.now() - startedAt)
    );

    const res = await this.repo.createIdempotent({
      tenantId,
      idempotencyKey: input.idempotencyKey,
      status,
      payload,
      degradedFallback: degraded,
      latencyMs: measuredLatencyMs,
      quotaCost: Math.max(1, Math.ceil(input.usageUnits)),
    });
    return res.record;
  }

  public async listTelemetryWindows(
    tenantId: string
  ): Promise<ProdEntityRecord<TelemetrySloPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getTelemetryWindow(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<TelemetrySloPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'TELEMETRY_WINDOW_NOT_FOUND',
        `Record "${id}" not found`
      );
    }
    return rec;
  }

  public async updateTelemetryWindow(
    tenantId: string,
    id: string,
    input: UpdateTelemetrySloInput
  ): Promise<ProdEntityRecord<TelemetrySloPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const startedAt = performance.now();
    const existing = await this.repo.getById(tenantId, id);
    if (!existing) {
      throw new ProdDomainError(
        404,
        'TELEMETRY_WINDOW_NOT_FOUND',
        `Record "${id}" not found`
      );
    }
    if (
      existing.version === 1 &&
      !verifyAuditHmac(
        existing.auditChecksum,
        'R12-F11',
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
    const nextPayload: TelemetrySloPayload = {
      ...existing.payload,
      errorCode: input.errorCode ?? existing.payload.errorCode,
    };
    const measuredLatencyMs = Math.max(
      0,
      Math.round(performance.now() - startedAt)
    );
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: nextPayload,
      degradedFallback: this.isTenantDegraded(tenantId),
      latencyMs: measuredLatencyMs,
    });
  }

  public async deleteTelemetryWindow(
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
        'TELEMETRY_WINDOW_NOT_FOUND',
        `Record "${id}" not found`
      );
    }
    return formatSseEvent('telemetry.slo.progress', {
      id: record.id,
      tenantId: record.tenantId,
      status: record.status,
      sampled: record.payload.sampled,
      samplingReason: record.payload.samplingReason,
      withinCpuSla: record.payload.withinCpuSla,
      version: record.version,
      cloudEventType:
        'com.meridian.r12.r07_telemetry_error_usage_metering_hook.v1',
      checksum: record.auditChecksum,
    });
  }
}
