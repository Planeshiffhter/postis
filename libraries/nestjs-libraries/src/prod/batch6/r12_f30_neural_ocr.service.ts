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

export type OcrPipelineEngine =
  | 'tesseract-fast'
  | 'surya-paddle'
  | 'minicpm-v-neural';

export interface OcrExtractionJobPayload {
  contractVersion: 'contracts.pdf.ops.http.v1';
  ownerId: 'OWN-02';
  filename: string;
  mimeType: string;
  pageCount: number;
  confidenceScore: number;
  selectedEngine: OcrPipelineEngine;
  wordBoundingBoxCount: number;
  markdownTableDigestSha256: string;
  msPerPage: number;
  withinCpuFastPathSla: boolean;
  createdByActorId: string;
}

export interface CreateOcrExtractionJobInput {
  idempotencyKey: string;
  filename: string;
  mimeType: string;
  pageCount: number;
  confidenceScore: number;
  extractedMarkdown: string;
  wordBoundingBoxCount: number;
  msPerPage?: number;
}

export interface UpdateOcrExtractionJobInput {
  expectedVersion: number;
  status: 'EXTRACTED' | 'TESSERACT_CPU_FALLBACK' | 'VERIFIED' | 'FAILED';
}

const ALLOWED_OCR_MIMES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/tiff',
]);

export function selectOcrEngine(
  confidenceScore: number,
  degraded: boolean
): OcrPipelineEngine {
  if (degraded || confidenceScore >= 0.9) {
    return 'tesseract-fast';
  }
  if (confidenceScore >= 0.7) {
    return 'surya-paddle';
  }
  return 'minicpm-v-neural';
}

@Injectable()
export class R12F30NeuralOcrService {
  private readonly repo: PostisPrismaEntityRepository<OcrExtractionJobPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch6PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<OcrExtractionJobPayload>(
      'R12-F30',
      'com.meridian.r12.r34_neural_ocr_r43_attachment_ingestion.v1',
      () => db.postisOcrExtractionJobsF30,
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

  public async createExtractionJob(
    tenantId: string,
    actorId: string,
    input: CreateOcrExtractionJobInput
  ): Promise<ProdEntityRecord<OcrExtractionJobPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    if (this.circuitBreaker.isOpen(tenantId)) {
      throw new ProdDomainError(
        503,
        'CIRCUIT_BREAKER_OPEN',
        'Circuit breaker is open for tenant'
      );
    }

    const normalizedMime = input.mimeType.trim().toLowerCase();
    if (!ALLOWED_OCR_MIMES.has(normalizedMime)) {
      throw new ProdDomainError(
        400,
        'UNSUPPORTED_ATTACHMENT_MIME',
        `Attachment MIME type ${input.mimeType} is not allowed for OCR ingestion`
      );
    }

    const degraded = this.degradedTenants.has(tenantId);
    const selectedEngine = selectOcrEngine(input.confidenceScore, degraded);
    const measuredMs = Math.max(1, Math.round(performance.now() - start));
    const msPerPage = input.msPerPage ?? measuredMs;
    const markdownTableDigestSha256 = createHash('sha256')
      .update(
        `${tenantId}|${input.filename}|${selectedEngine}|${input.extractedMarkdown}`
      )
      .digest('hex');

    const payload: OcrExtractionJobPayload = {
      contractVersion: 'contracts.pdf.ops.http.v1',
      ownerId: 'OWN-02',
      filename: input.filename,
      mimeType: normalizedMime,
      pageCount: input.pageCount,
      confidenceScore: input.confidenceScore,
      selectedEngine,
      wordBoundingBoxCount: input.wordBoundingBoxCount,
      markdownTableDigestSha256,
      msPerPage,
      withinCpuFastPathSla: msPerPage < 180,
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: degraded ? 'TESSERACT_CPU_FALLBACK' : 'EXTRACTED',
        payload,
        degradedFallback: degraded,
        latencyMs: measuredMs,
      });
      return res.record;
    } catch (err) {
      this.circuitBreaker.recordFailure(tenantId);
      throw err;
    }
  }

  public async listExtractionJobs(
    tenantId: string
  ): Promise<ProdEntityRecord<OcrExtractionJobPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getExtractionJob(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<OcrExtractionJobPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'OCR_JOB_NOT_FOUND',
        `Record "${id}" not found`
      );
    }
    if (
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F30',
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

  public async updateExtractionJob(
    tenantId: string,
    id: string,
    input: UpdateOcrExtractionJobInput
  ): Promise<ProdEntityRecord<OcrExtractionJobPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.repo.getById(tenantId, id);
    if (!existing) {
      throw new ProdDomainError(
        404,
        'OCR_JOB_NOT_FOUND',
        `Record "${id}" not found`
      );
    }
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: existing.payload,
      degradedFallback: input.status === 'TESSERACT_CPU_FALLBACK',
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
    });
  }

  public async deleteExtractionJob(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamProgress(tenantId: string, id: string): Promise<string> {
    const rec = await this.getExtractionJob(tenantId, id);
    return formatSseEvent('neural.ocr.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      filename: rec.payload.filename,
      selectedEngine: rec.payload.selectedEngine,
      status: rec.status,
      version: rec.version,
      cloudEventType:
        'com.meridian.r12.r34_neural_ocr_r43_attachment_ingestion.v1',
      checksum: rec.auditChecksum,
    });
  }
}
