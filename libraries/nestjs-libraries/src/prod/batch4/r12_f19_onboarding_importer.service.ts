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
import { Batch4PrismaClientLike } from './r12_f16_sdk_grants.service';

export type OnboardingStage =
  | 'IMPORT_PENDING'
  | 'TEMPLATE_SELECTED'
  | 'PREVIEW_VALIDATED'
  | 'COMPLETED';

const STAGE_ORDER: Record<OnboardingStage, number> = {
  IMPORT_PENDING: 0,
  TEMPLATE_SELECTED: 1,
  PREVIEW_VALIDATED: 2,
  COMPLETED: 3,
};

export interface OnboardingImporterPayload {
  contractVersion: 'internal.core.v1';
  ownerId: 'R12';
  sourcePlatform: 'csv' | 'notion' | 'buffer' | 'hootsuite';
  templateId: string;
  importedRowCount: number;
  deduplicatedRowCount: number;
  sanitizedTitles: string[];
  estimatedLcpMs: number;
  withinLcpSla: boolean;
  createdByActorId: string;
}

export interface CreateOnboardingImportInput {
  idempotencyKey: string;
  sourcePlatform: 'csv' | 'notion' | 'buffer' | 'hootsuite';
  templateId: string;
  rawTitles: string[];
  estimatedLcpMs?: number;
}

export interface UpdateOnboardingImportInput {
  expectedVersion: number;
  status: OnboardingStage;
  templateId?: string;
}

@Injectable()
export class R12F19OnboardingImporterService {
  private readonly repo: PostisPrismaEntityRepository<OnboardingImporterPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch4PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<OnboardingImporterPayload>(
      'R12-F19',
      'com.meridian.r12.zero_friction_importer_interactive_templates.v1',
      () => db.postisOnboardingProgressF19,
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

  public async startImport(
    tenantId: string,
    actorId: string,
    input: CreateOnboardingImportInput
  ): Promise<ProdEntityRecord<OnboardingImporterPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const startedAt = performance.now();

    const cleaned = input.rawTitles
      .map((t) => t.replace(/[<>]/g, '').trim())
      .filter((t) => t.length > 0);
    const uniqueTitles = Array.from(new Set(cleaned));
    const estimatedLcpMs = input.estimatedLcpMs ?? 820;

    const payload: OnboardingImporterPayload = {
      contractVersion: 'internal.core.v1',
      ownerId: 'R12',
      sourcePlatform: input.sourcePlatform,
      templateId: input.templateId,
      importedRowCount: cleaned.length,
      deduplicatedRowCount: uniqueTitles.length,
      sanitizedTitles: uniqueTitles,
      estimatedLcpMs,
      withinLcpSla: estimatedLcpMs < 1200,
      createdByActorId: actorId,
    };

    const res = await this.repo.createIdempotent({
      tenantId,
      idempotencyKey: input.idempotencyKey,
      status: 'IMPORT_PENDING',
      payload,
      degradedFallback: this.isTenantDegraded(tenantId),
      latencyMs: Math.max(0, Math.round(performance.now() - startedAt)),
      quotaCost: 1,
    });
    return res.record;
  }

  public async listImports(
    tenantId: string
  ): Promise<ProdEntityRecord<OnboardingImporterPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getImport(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<OnboardingImporterPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'ONBOARDING_IMPORT_NOT_FOUND',
        `Onboarding import "${id}" not found`
      );
    }
    return rec;
  }

  public async advanceImportStage(
    tenantId: string,
    id: string,
    input: UpdateOnboardingImportInput
  ): Promise<ProdEntityRecord<OnboardingImporterPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const startedAt = performance.now();
    const existing = await this.getImport(tenantId, id);
    if (
      existing.version === 1 &&
      !verifyAuditHmac(
        existing.auditChecksum,
        'R12-F19',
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

    const currentRank = STAGE_ORDER[existing.status as OnboardingStage] ?? 0;
    const nextRank = STAGE_ORDER[input.status];
    if (nextRank - currentRank > 1 || nextRank < currentRank) {
      throw new ProdDomainError(
        409,
        'INVALID_ONBOARDING_TRANSITION',
        `Cannot transition onboarding stage directly from ${existing.status} to ${input.status}`
      );
    }

    const nextPayload: OnboardingImporterPayload = {
      ...existing.payload,
      templateId: input.templateId ?? existing.payload.templateId,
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

  public async deleteImport(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamProgress(tenantId: string, id: string): Promise<string> {
    const rec = await this.getImport(tenantId, id);
    return formatSseEvent('onboarding.import.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      templateId: rec.payload.templateId,
      status: rec.status,
      deduplicatedRowCount: rec.payload.deduplicatedRowCount,
      version: rec.version,
      cloudEventType:
        'com.meridian.r12.zero_friction_importer_interactive_templates.v1',
      checksum: rec.auditChecksum,
    });
  }
}
