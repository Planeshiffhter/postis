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
import { Batch7PrismaClientLike } from './r12_f31_sovereign_deploy.service';

export interface I18nOverrideBundlePayload {
  contractVersion: 'internal.core.v1';
  ownerId: 'R12';
  localeCode: string;
  textDirection: 'rtl' | 'ltr';
  regionalCompliancePack: 'GDPR' | 'DPDP_IN' | 'CCPA' | 'LGPD' | 'GLOBAL';
  messageCount: number;
  gzippedBytes: number;
  withinBundleSizeSla: boolean;
  bundleSha256: string;
  createdByActorId: string;
}

export interface CreateI18nOverrideBundleInput {
  idempotencyKey: string;
  localeCode: string;
  regionalCompliancePack: 'GDPR' | 'DPDP_IN' | 'CCPA' | 'LGPD' | 'GLOBAL';
  icuMessages: Record<string, string>;
  gzippedBytes: number;
}

export interface UpdateI18nOverrideBundleInput {
  expectedVersion: number;
  status: 'PUBLISHED' | 'EN_US_FALLBACK' | 'ARCHIVED';
  gzippedBytes?: number;
}

const RTL_PREFIXES = new Set(['ar', 'he', 'fa', 'ur']);

export function isRtlLocale(localeCode: string): boolean {
  const prefix = localeCode.trim().toLowerCase().split(/[-_]/)[0] ?? '';
  return RTL_PREFIXES.has(prefix);
}

@Injectable()
export class R12F33I18nPackService {
  private readonly repo: PostisPrismaEntityRepository<I18nOverrideBundlePayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch7PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<I18nOverrideBundlePayload>(
      'R12-F33',
      'com.meridian.r12.full_i18n_rtl_regional_compliance_pack.v1',
      () => db.postisI18nOverrideBundlesF33,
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

  public async createBundle(
    tenantId: string,
    actorId: string,
    input: CreateI18nOverrideBundleInput
  ): Promise<ProdEntityRecord<I18nOverrideBundlePayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    if (this.circuitBreaker.isOpen(tenantId)) {
      throw new ProdDomainError(
        503,
        'CIRCUIT_BREAKER_OPEN',
        'Circuit breaker is open for tenant'
      );
    }

    if (input.gzippedBytes > 15_360) {
      throw new ProdDomainError(
        400,
        'I18N_BUNDLE_EXCEEDS_15KB_SLA',
        `Locale bundle size ${input.gzippedBytes} bytes exceeds 15KB gzipped SLA`
      );
    }

    const degraded = this.degradedTenants.has(tenantId);
    const keys = Object.keys(input.icuMessages).sort();
    const bundleSha256 = createHash('sha256')
      .update(
        `${tenantId}|${input.localeCode}|${
          input.regionalCompliancePack
        }|${JSON.stringify(keys.map((k) => [k, input.icuMessages[k]]))}`
      )
      .digest('hex');

    const payload: I18nOverrideBundlePayload = {
      contractVersion: 'internal.core.v1',
      ownerId: 'R12',
      localeCode: input.localeCode,
      textDirection: isRtlLocale(input.localeCode) ? 'rtl' : 'ltr',
      regionalCompliancePack: input.regionalCompliancePack,
      messageCount: keys.length,
      gzippedBytes: input.gzippedBytes,
      withinBundleSizeSla: input.gzippedBytes <= 15_360,
      bundleSha256,
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: degraded ? 'EN_US_FALLBACK' : 'PUBLISHED',
        payload,
        degradedFallback: degraded,
        latencyMs: Math.max(1, Math.round(performance.now() - start)),
      });
      return res.record;
    } catch (err) {
      this.circuitBreaker.recordFailure(tenantId);
      throw err;
    }
  }

  public async listBundles(
    tenantId: string
  ): Promise<ProdEntityRecord<I18nOverrideBundlePayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getBundle(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<I18nOverrideBundlePayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'I18N_BUNDLE_NOT_FOUND',
        `i18n bundle "${id}" not found`
      );
    }
    if (
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F33',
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

  public async updateBundle(
    tenantId: string,
    id: string,
    input: UpdateI18nOverrideBundleInput
  ): Promise<ProdEntityRecord<I18nOverrideBundlePayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.getBundle(tenantId, id);
    if (input.gzippedBytes !== undefined && input.gzippedBytes > 15_360) {
      throw new ProdDomainError(
        400,
        'I18N_BUNDLE_EXCEEDS_15KB_SLA',
        `Locale bundle size ${input.gzippedBytes} bytes exceeds 15KB gzipped SLA`
      );
    }
    const updatedPayload: I18nOverrideBundlePayload = {
      ...existing.payload,
      gzippedBytes: input.gzippedBytes ?? existing.payload.gzippedBytes,
    };
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: updatedPayload,
      degradedFallback: input.status === 'EN_US_FALLBACK',
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
    });
  }

  public async deleteBundle(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamProgress(tenantId: string, id: string): Promise<string> {
    const rec = await this.getBundle(tenantId, id);
    return formatSseEvent('i18n.pack.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      localeCode: rec.payload.localeCode,
      textDirection: rec.payload.textDirection,
      status: rec.status,
      version: rec.version,
      cloudEventType:
        'com.meridian.r12.full_i18n_rtl_regional_compliance_pack.v1',
      checksum: rec.auditChecksum,
    });
  }
}
