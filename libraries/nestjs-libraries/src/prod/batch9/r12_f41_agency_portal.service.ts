import { createHmac, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { performance } from 'perf_hooks';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { getValidatedSigningSecret } from '@gitroom/nestjs-libraries/security/postis-env';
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

export interface Batch9PrismaClientLike {
  postisAgencyClientPortalsF41: PrismaModelDelegate;
  postisComplianceApprovalGatesF42: PrismaModelDelegate;
  postisRevenueAttributionLinksF43: PrismaModelDelegate;
  postisProgrammaticVideoJobsF44: PrismaModelDelegate;
  postisGenerativeVisualAssetsF45: PrismaModelDelegate;
  postisTenantQuotaLedger: PrismaQuotaLedgerDelegate;
}

export interface AgencyClientPortalPayload {
  contractVersion: 'internal.agency_portal.v1';
  ownerId: 'R12';
  crossRepoRefs: ['R22', 'R05'];
  clientOrgName: string;
  customDomain: string;
  dnsStatus: 'VERIFIED' | 'CLOUDFLARE_SAAS_FALLBACK';
  zeroSeatMagicLinkToken: string;
  brandPrimaryHex: string;
  approvalSlaSeconds: number;
  withinTwoMinApprovalSla: boolean;
  createdByActorId: string;
}

export interface CreateAgencyPortalInput {
  idempotencyKey: string;
  clientOrgName: string;
  customDomain: string;
  dnsVerified: boolean;
  brandPrimaryHex: string;
  approvalSlaSeconds?: number;
  magicLinkToken?: string;
}

export interface UpdateAgencyPortalInput {
  expectedVersion: number;
  status: 'ACTIVE' | 'CLIENT_APPROVED' | 'SUSPENDED';
  dnsVerified?: boolean;
  approvalSlaSeconds?: number;
}

const RESERVED_HOSTS = new Set([
  'localhost',
  '127.0.0.1',
  '0.0.0.0',
  'internal',
  'postis.local',
]);

const DOMAIN_REGEX =
  /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

export function signGuestMagicLinkToken(
  tenantId: string,
  customDomain: string,
  clientOrgName: string
): string {
  const secret = getValidatedSigningSecret();
  return createHmac('sha256', secret)
    .update(`${tenantId}|${customDomain.toLowerCase()}|${clientOrgName}`)
    .digest('hex');
}

export function verifyGuestMagicLinkToken(
  tenantId: string,
  customDomain: string,
  clientOrgName: string,
  providedHex: string
): boolean {
  const expected = signGuestMagicLinkToken(
    tenantId,
    customDomain,
    clientOrgName
  );
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(providedHex, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

@Injectable()
export class R12F41AgencyPortalService {
  private readonly repo: PostisPrismaEntityRepository<AgencyClientPortalPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch9PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<AgencyClientPortalPayload>(
      'R12-F41',
      'com.meridian.r12.white_label_agency_client_portals.v1',
      () => db.postisAgencyClientPortalsF41,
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

  public async createPortal(
    tenantId: string,
    actorId: string,
    input: CreateAgencyPortalInput
  ): Promise<ProdEntityRecord<AgencyClientPortalPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    if (this.circuitBreaker.isOpen(tenantId)) {
      throw new ProdDomainError(
        503,
        'CIRCUIT_BREAKER_OPEN',
        'Circuit breaker is open for tenant'
      );
    }
    if (this.degradedTenants.has(tenantId)) {
      throw new ProdDomainError(
        503,
        'AGENCY_PORTAL_DEGRADED_FAIL_CLOSED',
        'White-label agency portals cannot be provisioned while degraded'
      );
    }

    const normalizedDomain = input.customDomain.trim().toLowerCase();
    if (
      RESERVED_HOSTS.has(normalizedDomain) ||
      !DOMAIN_REGEX.test(normalizedDomain)
    ) {
      throw new ProdDomainError(
        400,
        'INVALID_CUSTOM_DOMAIN',
        `Custom domain "${input.customDomain}" is invalid or reserved`
      );
    }

    const expectedToken = signGuestMagicLinkToken(
      tenantId,
      normalizedDomain,
      input.clientOrgName
    );
    if (
      input.magicLinkToken &&
      !verifyGuestMagicLinkToken(
        tenantId,
        normalizedDomain,
        input.clientOrgName,
        input.magicLinkToken
      )
    ) {
      throw new ProdDomainError(
        400,
        'INVALID_MAGIC_LINK_SIGNATURE',
        'Zero-seat guest magic-link HMAC-SHA256 verification failed'
      );
    }

    const approvalSlaSeconds = input.approvalSlaSeconds ?? 90;
    const latencyMs = Math.max(1, Math.round(performance.now() - start));
    const payload: AgencyClientPortalPayload = {
      contractVersion: 'internal.agency_portal.v1',
      ownerId: 'R12',
      crossRepoRefs: ['R22', 'R05'],
      clientOrgName: input.clientOrgName,
      customDomain: normalizedDomain,
      dnsStatus: input.dnsVerified ? 'VERIFIED' : 'CLOUDFLARE_SAAS_FALLBACK',
      zeroSeatMagicLinkToken: expectedToken,
      brandPrimaryHex: input.brandPrimaryHex,
      approvalSlaSeconds,
      withinTwoMinApprovalSla: approvalSlaSeconds < 120,
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: 'ACTIVE',
        payload,
        degradedFallback: !input.dnsVerified,
        latencyMs,
      });
      return res.record;
    } catch (err) {
      this.circuitBreaker.recordFailure(tenantId);
      throw err;
    }
  }

  public async listPortals(
    tenantId: string
  ): Promise<ProdEntityRecord<AgencyClientPortalPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getPortal(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<AgencyClientPortalPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'AGENCY_PORTAL_NOT_FOUND',
        `Agency client portal "${id}" not found`
      );
    }
    if (
      rec.version === 1 &&
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F41',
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

  public async updatePortal(
    tenantId: string,
    id: string,
    input: UpdateAgencyPortalInput
  ): Promise<ProdEntityRecord<AgencyClientPortalPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.getPortal(tenantId, id);
    const approvalSlaSeconds =
      input.approvalSlaSeconds ?? existing.payload.approvalSlaSeconds;
    const dnsStatus =
      input.dnsVerified === undefined
        ? existing.payload.dnsStatus
        : input.dnsVerified
        ? 'VERIFIED'
        : 'CLOUDFLARE_SAAS_FALLBACK';

    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: {
        ...existing.payload,
        dnsStatus,
        approvalSlaSeconds,
        withinTwoMinApprovalSla: approvalSlaSeconds < 120,
      },
      degradedFallback: dnsStatus === 'CLOUDFLARE_SAAS_FALLBACK',
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
    });
  }

  public async deletePortal(
    tenantId: string,
    id: string
  ): Promise<{ deleted: true; id: string }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    await this.repo.deleteEntity(tenantId, id);
    return { deleted: true, id };
  }

  public async streamPortal(tenantId: string, id: string): Promise<string> {
    const rec = await this.getPortal(tenantId, id);
    return formatSseEvent('agency.portal.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      status: rec.status,
      customDomain: rec.payload.customDomain,
      dnsStatus: rec.payload.dnsStatus,
      withinTwoMinApprovalSla: rec.payload.withinTwoMinApprovalSla,
      version: rec.version,
    });
  }
}
