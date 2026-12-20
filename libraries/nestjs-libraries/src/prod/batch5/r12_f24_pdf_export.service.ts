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

export interface PdfExportJobPayload {
  contractVersion: 'contracts.pdf.render.http.v1';
  ownerId: 'OWN-01';
  templateName: string;
  brandTitle: string;
  sanitizedHtmlDigestSha256: string;
  pageCount: number;
  pdfStandard: 'PDF/A-2b';
  renderDurationMs: number;
  withinRenderSla: boolean;
  createdByActorId: string;
}

export interface CreatePdfExportJobInput {
  idempotencyKey: string;
  templateName: string;
  brandTitle: string;
  htmlTemplateBody: string;
  pageCount: number;
  renderDurationMs?: number;
}

export interface UpdatePdfExportJobInput {
  expectedVersion: number;
  status: 'RENDERED' | 'QUEUED_DEGRADED' | 'DELIVERED' | 'FAILED';
}

function sanitizePdfTemplateHtml(rawHtml: string): string {
  if (/javascript\s*:/i.test(rawHtml)) {
    throw new ProdDomainError(
      400,
      'PDF_TEMPLATE_UNSAFE_URI',
      'Active javascript: URIs are prohibited in deterministic PDF templates'
    );
  }
  return rawHtml.replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '').trim();
}

@Injectable()
export class R12F24PdfExportService {
  private readonly repo: PostisPrismaEntityRepository<PdfExportJobPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch5PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<PdfExportJobPayload>(
      'R12-F24',
      'com.meridian.r12.r01_deterministic_pdf_branded_report_export.v1',
      () => db.postisDocumentExportJobsF24,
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

  public async createExportJob(
    tenantId: string,
    actorId: string,
    input: CreatePdfExportJobInput
  ): Promise<ProdEntityRecord<PdfExportJobPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const startedAt = performance.now();

    const cleanHtml = sanitizePdfTemplateHtml(input.htmlTemplateBody);
    const sanitizedHtmlDigestSha256 = createHash('sha256')
      .update(`${input.templateName}:${input.brandTitle}:${cleanHtml}`)
      .digest('hex');
    const degraded = this.isTenantDegraded(tenantId);
    const renderDurationMs = input.renderDurationMs ?? 320;

    const payload: PdfExportJobPayload = {
      contractVersion: 'contracts.pdf.render.http.v1',
      ownerId: 'OWN-01',
      templateName: input.templateName,
      brandTitle: input.brandTitle,
      sanitizedHtmlDigestSha256,
      pageCount: input.pageCount,
      pdfStandard: 'PDF/A-2b',
      renderDurationMs,
      withinRenderSla: renderDurationMs < 900,
      createdByActorId: actorId,
    };

    const res = await this.repo.createIdempotent({
      tenantId,
      idempotencyKey: input.idempotencyKey,
      status: degraded ? 'QUEUED_DEGRADED' : 'RENDERED',
      payload,
      degradedFallback: degraded,
      latencyMs: Math.max(0, Math.round(performance.now() - startedAt)),
      quotaCost: 1,
    });
    return res.record;
  }

  public async listExportJobs(
    tenantId: string
  ): Promise<ProdEntityRecord<PdfExportJobPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getExportJob(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<PdfExportJobPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'PDF_EXPORT_NOT_FOUND',
        `PDF export job "${id}" not found`
      );
    }
    return rec;
  }

  public async updateExportJob(
    tenantId: string,
    id: string,
    input: UpdatePdfExportJobInput
  ): Promise<ProdEntityRecord<PdfExportJobPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const startedAt = performance.now();
    const existing = await this.getExportJob(tenantId, id);
    if (
      existing.version === 1 &&
      !verifyAuditHmac(
        existing.auditChecksum,
        'R12-F24',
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

  public async deleteExportJob(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamProgress(tenantId: string, id: string): Promise<string> {
    const rec = await this.getExportJob(tenantId, id);
    return formatSseEvent('pdf.export.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      templateName: rec.payload.templateName,
      status: rec.status,
      version: rec.version,
      cloudEventType:
        'com.meridian.r12.r01_deterministic_pdf_branded_report_export.v1',
      checksum: rec.auditChecksum,
    });
  }
}
