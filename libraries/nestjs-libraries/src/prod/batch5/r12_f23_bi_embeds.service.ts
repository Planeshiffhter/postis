import { Injectable } from '@nestjs/common';
import { createHash, createHmac } from 'crypto';
import { performance } from 'perf_hooks';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { getValidatedSigningSecret } from '@gitroom/nestjs-libraries/security/postis-env';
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

export interface BiEmbedSchedulePayload {
  contractVersion: 'contracts.bi.embed.jwt.v1';
  ownerId: 'OWN-15';
  dashboardId: string;
  scheduleCron: string;
  ttlSeconds: number;
  expiresAtIso: string;
  embedTokenSha256: string;
  withinRenderSla: boolean;
  createdByActorId: string;
}

export interface CreateBiEmbedScheduleInput {
  idempotencyKey: string;
  dashboardId: string;
  scheduleCron: string;
  ttlSeconds: number;
  widgetRenderP95Ms?: number;
}

export interface UpdateBiEmbedScheduleInput {
  expectedVersion: number;
  status: 'ACTIVE' | 'PAUSED' | 'REVOKED';
  scheduleCron?: string;
}

function mintShortLivedEmbedJwt(
  tenantId: string,
  dashboardId: string,
  actorId: string,
  ttlSeconds: number
): { token: string; expiresAtIso: string } {
  const nowSec = Math.floor(Date.now() / 1000);
  const expSec = nowSec + ttlSeconds;
  const headerB64 = Buffer.from(
    JSON.stringify({ alg: 'HS256', typ: 'JWT' })
  ).toString('base64url');
  const bodyB64 = Buffer.from(
    JSON.stringify({
      sub: actorId,
      tenantId,
      dashboardId,
      iat: nowSec,
      exp: expSec,
    })
  ).toString('base64url');
  const sig = createHmac('sha256', getValidatedSigningSecret())
    .update(`${headerB64}.${bodyB64}`)
    .digest('base64url');
  return {
    token: `${headerB64}.${bodyB64}.${sig}`,
    expiresAtIso: new Date(expSec * 1000).toISOString(),
  };
}

@Injectable()
export class R12F23BiEmbedsService {
  private readonly repo: PostisPrismaEntityRepository<BiEmbedSchedulePayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch5PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<BiEmbedSchedulePayload>(
      'R12-F23',
      'com.meridian.r12.r37_embedded_analytics_executive_dashboards.v1',
      () => db.postisReportSchedulesF23,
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

  public async createEmbedSchedule(
    tenantId: string,
    actorId: string,
    input: CreateBiEmbedScheduleInput
  ): Promise<ProdEntityRecord<BiEmbedSchedulePayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const startedAt = performance.now();

    if (input.ttlSeconds > 900) {
      throw new ProdDomainError(
        400,
        'EMBED_JWT_TTL_TOO_LONG',
        'BI embed JWT TTL must not exceed 900 seconds (15 minutes)'
      );
    }

    const minted = mintShortLivedEmbedJwt(
      tenantId,
      input.dashboardId,
      actorId,
      input.ttlSeconds
    );
    const embedTokenSha256 = createHash('sha256')
      .update(minted.token)
      .digest('hex');
    const renderMs = input.widgetRenderP95Ms ?? 140;

    const payload: BiEmbedSchedulePayload = {
      contractVersion: 'contracts.bi.embed.jwt.v1',
      ownerId: 'OWN-15',
      dashboardId: input.dashboardId,
      scheduleCron: input.scheduleCron,
      ttlSeconds: input.ttlSeconds,
      expiresAtIso: minted.expiresAtIso,
      embedTokenSha256,
      withinRenderSla: renderMs < 250,
      createdByActorId: actorId,
    };

    const res = await this.repo.createIdempotent({
      tenantId,
      idempotencyKey: input.idempotencyKey,
      status: 'ACTIVE',
      payload,
      degradedFallback: this.isTenantDegraded(tenantId),
      latencyMs: Math.max(0, Math.round(performance.now() - startedAt)),
      quotaCost: 1,
    });
    return res.record;
  }

  public async listEmbedSchedules(
    tenantId: string
  ): Promise<ProdEntityRecord<BiEmbedSchedulePayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getEmbedSchedule(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<BiEmbedSchedulePayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'BI_EMBED_NOT_FOUND',
        `BI embed schedule "${id}" not found`
      );
    }
    return rec;
  }

  public async updateEmbedSchedule(
    tenantId: string,
    id: string,
    input: UpdateBiEmbedScheduleInput
  ): Promise<ProdEntityRecord<BiEmbedSchedulePayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const startedAt = performance.now();
    const existing = await this.getEmbedSchedule(tenantId, id);
    if (
      existing.version === 1 &&
      !verifyAuditHmac(
        existing.auditChecksum,
        'R12-F23',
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

    const nextPayload: BiEmbedSchedulePayload = {
      ...existing.payload,
      scheduleCron: input.scheduleCron ?? existing.payload.scheduleCron,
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

  public async deleteEmbedSchedule(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamProgress(tenantId: string, id: string): Promise<string> {
    const rec = await this.getEmbedSchedule(tenantId, id);
    return formatSseEvent('bi.embed.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      dashboardId: rec.payload.dashboardId,
      status: rec.status,
      version: rec.version,
      cloudEventType:
        'com.meridian.r12.r37_embedded_analytics_executive_dashboards.v1',
      checksum: rec.auditChecksum,
    });
  }
}
