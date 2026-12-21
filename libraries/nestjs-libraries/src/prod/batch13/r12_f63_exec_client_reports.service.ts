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
import { Batch13PrismaClientLike } from './r12_f61_crisis_kill_switch.service';

export interface ExecClientReportPayload {
  contractVersion: 'internal.exec_client_report.v1';
  ownerId: 'R12';
  crossRepoRefs: ['R01', 'R30', 'R37', 'R38'];
  clientName: string;
  reportMonth: string;
  outputFormat: 'PDF' | 'SLIDES' | 'BOTH';
  whiteLabelUrl: string;
  formattedMetrics: Record<string, number | 'N/A'>;
  missingMetricsCount: number;
  naBadgeApplied: boolean;
  reportChecksumSha256: string;
  withinFifteenSecSla: boolean;
  createdByActorId: string;
}

export interface CreateExecClientReportInput {
  idempotencyKey: string;
  clientName: string;
  reportMonth: string;
  outputFormat: 'PDF' | 'SLIDES' | 'BOTH';
  whiteLabelDomain: string;
  metrics: Record<string, number | null>;
}

export interface UpdateExecClientReportInput {
  expectedVersion: number;
  status: 'GENERATED' | 'SHARED_WITH_CLIENT' | 'ARCHIVED';
}

const HTTPS_DOMAIN_REGEX = /^https:\/\/[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

@Injectable()
export class R12F63ExecClientReportsService {
  private readonly repo: PostisPrismaEntityRepository<ExecClientReportPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch13PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<ExecClientReportPayload>(
      'R12-F63',
      'com.meridian.r12.executive_pdf_slide_client_reports.v1',
      () => db.postisExecClientReportsF63,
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

  public async generateReport(
    tenantId: string,
    actorId: string,
    input: CreateExecClientReportInput
  ): Promise<ProdEntityRecord<ExecClientReportPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    if (this.circuitBreaker.isOpen(tenantId)) {
      throw new ProdDomainError(
        503,
        'CIRCUIT_BREAKER_OPEN',
        'Circuit breaker is open for tenant'
      );
    }
    if (!HTTPS_DOMAIN_REGEX.test(input.whiteLabelDomain)) {
      throw new ProdDomainError(
        400,
        'INVALID_WHITELABEL_DOMAIN',
        `White-label domain "${input.whiteLabelDomain}" must use HTTPS`
      );
    }

    const formattedMetrics: Record<string, number | 'N/A'> = {};
    let missingMetricsCount = 0;
    for (const [key, val] of Object.entries(input.metrics)) {
      if (val === null || val === undefined) {
        formattedMetrics[key] = 'N/A';
        missingMetricsCount += 1;
      } else {
        formattedMetrics[key] = val;
      }
    }

    const reportChecksumSha256 = createHash('sha256')
      .update(
        JSON.stringify({
          tenantId,
          clientName: input.clientName,
          reportMonth: input.reportMonth,
          formattedMetrics,
        })
      )
      .digest('hex');

    const latencyMs = Math.max(1, Math.round(performance.now() - start));
    const naBadgeApplied =
      missingMetricsCount > 0 || this.degradedTenants.has(tenantId);

    const payload: ExecClientReportPayload = {
      contractVersion: 'internal.exec_client_report.v1',
      ownerId: 'R12',
      crossRepoRefs: ['R01', 'R30', 'R37', 'R38'],
      clientName: input.clientName,
      reportMonth: input.reportMonth,
      outputFormat: input.outputFormat,
      whiteLabelUrl: `${input.whiteLabelDomain}/reports/${
        input.reportMonth
      }/${reportChecksumSha256.slice(0, 12)}`,
      formattedMetrics,
      missingMetricsCount,
      naBadgeApplied,
      reportChecksumSha256,
      withinFifteenSecSla: latencyMs < 15_000,
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: 'GENERATED',
        payload,
        degradedFallback: naBadgeApplied,
        latencyMs,
      });
      return res.record;
    } catch (err) {
      this.circuitBreaker.recordFailure(tenantId);
      throw err;
    }
  }

  public async listReports(
    tenantId: string
  ): Promise<ProdEntityRecord<ExecClientReportPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getReport(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<ExecClientReportPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'EXEC_REPORT_NOT_FOUND',
        `Executive client report "${id}" not found`
      );
    }
    if (
      rec.version === 1 &&
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F63',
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

  public async updateReport(
    tenantId: string,
    id: string,
    input: UpdateExecClientReportInput
  ): Promise<ProdEntityRecord<ExecClientReportPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.getReport(tenantId, id);
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: existing.payload,
      degradedFallback: existing.degradedFallback,
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
    });
  }

  public async deleteReport(
    tenantId: string,
    id: string
  ): Promise<{ deleted: true; id: string }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    await this.repo.deleteEntity(tenantId, id);
    return { deleted: true, id };
  }

  public async streamReport(tenantId: string, id: string): Promise<string> {
    const rec = await this.getReport(tenantId, id);
    return formatSseEvent('exec.report.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      status: rec.status,
      naBadgeApplied: rec.payload.naBadgeApplied,
      whiteLabelUrl: rec.payload.whiteLabelUrl,
      version: rec.version,
    });
  }
}
