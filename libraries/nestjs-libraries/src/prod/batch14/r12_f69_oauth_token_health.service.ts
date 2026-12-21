import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { performance } from 'node:perf_hooks';
import { PrismaService } from '../../database/prisma/prisma.service';
import {
  buildCloudEvent,
  formatSseEvent,
  TenantCircuitBreaker,
  TenantRateLimiter,
  encryptSensitiveText,
  PostisPrismaEntityRepository,
  ProdDomainError,
  ProdEntityRecord,
} from '../batch1/batch1.repository';
import { Batch14PrismaClientLike } from './r12_f66_wcag_alt_caption.service';

export type OAuthHealthStatus =
  | 'HEALTHY'
  | 'EXPIRING_SOON'
  | 'REAUTH_SENT'
  | 'RECOVERED'
  | 'REVOKED';

export interface OAuthTokenHealthPayload {
  contractVersion: 'internal.core.v1';
  ownerId: 'R12';
  provider: 'instagram' | 'linkedin' | 'x' | 'youtube' | 'threads';
  accountHandle: string;
  expiresInHours: number;
  uptimePct: number;
  meetsUptimeSla: boolean;
  tokenFingerprintSha256: string;
  encryptedTokenEnvelope: string;
  notifyTargetEmail: string;
  routedToBackupOwner: boolean;
  reauthLinkHashSha256: string;
  createdByActorId: string;
  cloudEventId: string;
}

export interface CreateOAuthTokenHealthInput {
  idempotencyKey: string;
  provider: 'instagram' | 'linkedin' | 'x' | 'youtube' | 'threads';
  accountHandle: string;
  rawOAuthToken: string;
  expiresInHours: number;
  uptimePct: number;
  primaryOwnerEmail: string;
  adminOoo?: boolean;
  backupOwnerEmail?: string;
}

export interface UpdateOAuthTokenHealthInput {
  expectedVersion: number;
  status: OAuthHealthStatus;
}

@Injectable()
export class R12F69OAuthTokenHealthService {
  private readonly repo: PostisPrismaEntityRepository<OAuthTokenHealthPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch14PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<OAuthTokenHealthPayload>(
      'R12-F69',
      'com.meridian.r12.oauth_token_health_recovery.v1',
      () => db.postisOAuthTokenHealthF69,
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

  public async probeTokenHealth(
    tenantId: string,
    actorId: string,
    input: CreateOAuthTokenHealthInput
  ): Promise<{
    record: ProdEntityRecord<OAuthTokenHealthPayload>;
    deduplicated: boolean;
  }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const started = performance.now();

    if (input.adminOoo && !input.backupOwnerEmail) {
      throw new ProdDomainError(
        400,
        'BACKUP_OWNER_REQUIRED',
        'Admin is marked OOO: a fallback backupOwnerEmail is required for zero-silent-failure OAuth re-auth routing'
      );
    }

    const degraded = this.isTenantDegraded(tenantId);
    const tokenFingerprintSha256 = createHash('sha256').update(input.rawOAuthToken).digest('hex');
    const encryptedTokenEnvelope = encryptSensitiveText(input.rawOAuthToken);
    const notifyTargetEmail =
      input.adminOoo && input.backupOwnerEmail
        ? input.backupOwnerEmail
        : input.primaryOwnerEmail;
    const routedToBackupOwner = Boolean(
      input.adminOoo && input.backupOwnerEmail
    );

    const status: OAuthHealthStatus =
      input.expiresInHours <= 0
        ? 'REVOKED'
        : input.expiresInHours <= 72
          ? degraded
            ? 'EXPIRING_SOON'
            : 'REAUTH_SENT'
          : 'HEALTHY';

    const reauthLinkHashSha256 = createHash('sha256').update(
      `${tenantId}|${input.provider}|${input.accountHandle}|${notifyTargetEmail}`
    ).digest('hex');

    const cloudEvent = buildCloudEvent({ type: 'com.meridian.r12.oauth_token_health_recovery.v1', source: `/tenants/${tenantId}/oauth-health`, subject: input.idempotencyKey, tenantId, data: {
        provider: input.provider,
        expiresInHours: input.expiresInHours,
        status,
        routedToBackupOwner,
      } });

    const payload: OAuthTokenHealthPayload = {
      contractVersion: 'internal.core.v1',
      ownerId: 'R12',
      provider: input.provider,
      accountHandle: input.accountHandle,
      expiresInHours: input.expiresInHours,
      uptimePct: input.uptimePct,
      meetsUptimeSla: input.uptimePct >= 99.5,
      tokenFingerprintSha256,
      encryptedTokenEnvelope,
      notifyTargetEmail,
      routedToBackupOwner,
      reauthLinkHashSha256,
      createdByActorId: actorId,
      cloudEventId: cloudEvent.id,
    };

    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    const res = await this.repo.createIdempotent({
      tenantId,
      idempotencyKey: input.idempotencyKey,
      status,
      payload,
      degradedFallback: degraded,
      latencyMs,
      quotaCost: 1,
    });
    return { record: res.record, deduplicated: res.deduplicated };
  }

  public listProbes(
    tenantId: string
  ): Promise<ProdEntityRecord<OAuthTokenHealthPayload>[]> {
    return this.repo.listByTenant(tenantId);
  }

  public getProbe(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<OAuthTokenHealthPayload>> {
    return this.repo.getById(tenantId, id);
  }

  public async updateProbe(
    tenantId: string,
    id: string,
    input: UpdateOAuthTokenHealthInput
  ): Promise<ProdEntityRecord<OAuthTokenHealthPayload>> {
    const started = performance.now();
    const existing = await this.repo.getById(tenantId, id);
    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: existing.payload,
      degradedFallback: existing.degradedFallback,
      latencyMs,
    });
  }

  public deleteProbe(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamProbe(tenantId: string, id: string): Promise<string> {
    const rec = await this.repo.getById(tenantId, id);
    return (
      formatSseEvent('oauth_health.probe', {
        id: rec.id,
        status: rec.status,
        provider: rec.payload.provider,
        meetsUptimeSla: rec.payload.meetsUptimeSla,
        routedToBackupOwner: rec.payload.routedToBackupOwner,
      }) + formatSseEvent('done', { id: rec.id, checksum: rec.auditChecksum })
    );
  }
}
