import { createHash, createHmac, timingSafeEqual } from 'crypto';
import { Injectable, Optional } from '@nestjs/common';
import { getValidatedSigningSecret } from './postis-env';

export type PostisRole = 'viewer' | 'editor' | 'admin' | 'owner';

export interface AuthenticatedPrincipal {
  tenantId: string;
  actorId: string;
  roles: PostisRole[];
  authMethod: 'bearer' | 'api_key' | 'session';
  issuedAtSec: number;
  expiresAtSec: number;
}

export interface AuthRequestLike {
  headers: Record<string, string | string[] | undefined>;
}

export interface PrismaAuthLookupLike {
  organization?: {
    findFirst: (args: {
      where: Record<string, unknown>;
    }) => Promise<{ id: string; apiKey?: string | null } | null>;
  };
  userOrganization?: {
    findFirst: (args: { where: Record<string, unknown> }) => Promise<{
      userId: string;
      organizationId: string;
      role: string;
      disabled: boolean;
    } | null>;
  };
}

export class PostisAuthError extends Error {
  public readonly statusCode: 401 | 403;
  public readonly code:
    | 'UNAUTHENTICATED'
    | 'TENANT_MISMATCH'
    | 'TENANT_HEADER_MISMATCH'
    | 'FORBIDDEN_ROLE';
  public readonly headers: Record<string, string>;

  constructor(
    statusCode: 401 | 403,
    code:
      | 'UNAUTHENTICATED'
      | 'TENANT_MISMATCH'
      | 'TENANT_HEADER_MISMATCH'
      | 'FORBIDDEN_ROLE',
    message: string
  ) {
    super(message);
    this.name = 'PostisAuthError';
    this.statusCode = statusCode;
    this.code = code;
    this.headers = { 'Cache-Control': 'no-store' };
  }

  public toJsonResponse(): {
    statusCode: 401 | 403;
    headers: Record<string, string>;
    body: { error: string; message: string };
  } {
    return {
      statusCode: this.statusCode,
      headers: this.headers,
      body: { error: this.code, message: this.message },
    };
  }
}

const ROLE_WEIGHT: Record<PostisRole, number> = {
  viewer: 1,
  editor: 2,
  admin: 3,
  owner: 4,
};

const VALID_ROLES = new Set<string>(['viewer', 'editor', 'admin', 'owner']);

function mapPrismaRoleToPostisRole(dbRole: string): PostisRole[] {
  const upper = dbRole.toUpperCase();
  if (upper === 'SUPERADMIN') {
    return ['owner'];
  }
  if (upper === 'ADMIN') {
    return ['admin'];
  }
  if (upper === 'USER') {
    return ['editor'];
  }
  return ['viewer'];
}

function getHeader(
  headers: Record<string, string | string[] | undefined>,
  name: string
): string | undefined {
  const lower = name.toLowerCase();
  for (const [key, val] of Object.entries(headers)) {
    if (key.toLowerCase() === lower) {
      return Array.isArray(val) ? val[0] : val;
    }
  }
  return undefined;
}

function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function signPostisToken(
  payload: {
    tenantId: string;
    actorId: string;
    roles: PostisRole[];
    authMethod?: 'bearer' | 'api_key' | 'session';
    ttlSec?: number;
  },
  secret: string
): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const claims: AuthenticatedPrincipal = {
    tenantId: payload.tenantId,
    actorId: payload.actorId,
    roles: payload.roles,
    authMethod: payload.authMethod ?? 'bearer',
    issuedAtSec: nowSec,
    expiresAtSec: nowSec + Math.max(30, payload.ttlSec ?? 900),
  };
  const headerB64 = Buffer.from(
    JSON.stringify({ alg: 'HS256', typ: 'POSTIS-AUTH' })
  ).toString('base64url');
  const payloadB64 = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const sig = createHmac('sha256', secret)
    .update(`${headerB64}.${payloadB64}`, 'utf8')
    .digest('base64url');
  return `${headerB64}.${payloadB64}.${sig}`;
}

@Injectable()
export class PostisAuthGuard {
  private readonly explicitSecret?: string;
  private readonly prisma?: PrismaAuthLookupLike;

  constructor(
    @Optional() signingSecretOrPrisma?: string | PrismaAuthLookupLike,
    @Optional() prisma?: PrismaAuthLookupLike
  ) {
    if (typeof signingSecretOrPrisma === 'string') {
      this.explicitSecret = signingSecretOrPrisma;
      this.prisma = prisma;
    } else {
      this.prisma = signingSecretOrPrisma ?? prisma;
    }
  }

  private resolveSecret(): string {
    return getValidatedSigningSecret(this.explicitSecret);
  }

  private verifySignedToken(rawToken: string): AuthenticatedPrincipal {
    const parts = rawToken.split('.');
    if (parts.length !== 3) {
      throw new PostisAuthError(401, 'UNAUTHENTICATED', 'Malformed auth token');
    }

    const [headerB64, payloadB64, sigB64] = parts;
    const expectedSig = createHmac('sha256', this.resolveSecret())
      .update(`${headerB64}.${payloadB64}`, 'utf8')
      .digest('base64url');

    if (!constantTimeEquals(sigB64, expectedSig)) {
      throw new PostisAuthError(
        401,
        'UNAUTHENTICATED',
        'Invalid auth token signature'
      );
    }

    let claims: AuthenticatedPrincipal;
    try {
      claims = JSON.parse(
        Buffer.from(payloadB64, 'base64url').toString('utf8')
      ) as AuthenticatedPrincipal;
    } catch {
      throw new PostisAuthError(
        401,
        'UNAUTHENTICATED',
        'Invalid token payload'
      );
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (
      !claims ||
      typeof claims.tenantId !== 'string' ||
      !claims.tenantId.trim() ||
      typeof claims.actorId !== 'string' ||
      !claims.actorId.trim() ||
      !Array.isArray(claims.roles) ||
      typeof claims.expiresAtSec !== 'number' ||
      claims.expiresAtSec < nowSec
    ) {
      throw new PostisAuthError(
        401,
        'UNAUTHENTICATED',
        'Expired or incomplete auth claims'
      );
    }

    return claims;
  }

  public authenticateRequest(req: AuthRequestLike): AuthenticatedPrincipal {
    const authHeader = getHeader(req.headers, 'authorization');
    const apiKeyHeader = getHeader(req.headers, 'x-api-key');
    const cookieHeader = getHeader(req.headers, 'cookie');

    let rawToken: string | undefined;
    if (authHeader && /^Bearer\s+.+/i.test(authHeader.trim())) {
      rawToken = authHeader
        .trim()
        .replace(/^Bearer\s+/i, '')
        .trim();
    } else if (apiKeyHeader && apiKeyHeader.trim()) {
      rawToken = apiKeyHeader.trim();
    } else if (cookieHeader) {
      const match = /(?:^|;\s*)postis_session=([^;]+)/.exec(cookieHeader);
      if (match) {
        rawToken = match[1].trim();
      }
    }

    if (!rawToken) {
      throw new PostisAuthError(
        401,
        'UNAUTHENTICATED',
        'Valid Bearer token, API key, or signed session cookie is required'
      );
    }

    const claims = this.verifySignedToken(rawToken);
    const xTenantId = getHeader(req.headers, 'x-tenant-id');
    if (xTenantId && xTenantId.trim() !== claims.tenantId) {
      throw new PostisAuthError(
        403,
        'TENANT_HEADER_MISMATCH',
        'x-tenant-id header does not match authenticated tenant'
      );
    }

    return claims;
  }

  /**
   * Async production auth resolver wired directly to PrismaService:
   * - Supports SHA-256 DB API-key lookup against prisma.organization
   * - Verifies session/Bearer tokens and cross-checks prisma.userOrganization membership when Prisma is bound
   * - Strictly fail-closed on missing, invalid, disabled, or cross-tenant credentials
   */
  public async authenticateRequestAsync(
    req: AuthRequestLike
  ): Promise<AuthenticatedPrincipal> {
    const apiKeyHeader = getHeader(req.headers, 'x-api-key')?.trim();
    const authHeader = getHeader(req.headers, 'authorization')?.trim();
    const cookieHeader = getHeader(req.headers, 'cookie');

    // 1. Real DB API key lookup via SHA-256 lookupHash against prisma.organization
    if (
      apiKeyHeader &&
      !apiKeyHeader.includes('.') &&
      this.prisma?.organization
    ) {
      const lookupHash = sha256Hex(apiKeyHeader);
      const org = await this.prisma.organization.findFirst({
        where: {
          OR: [{ apiKey: lookupHash }, { apiKey: apiKeyHeader }],
          deletedAt: null,
        },
      });
      if (!org) {
        throw new PostisAuthError(
          401,
          'UNAUTHENTICATED',
          'Invalid or revoked organization API key'
        );
      }
      const xTenantId = getHeader(req.headers, 'x-tenant-id');
      if (xTenantId && xTenantId.trim() !== org.id) {
        throw new PostisAuthError(
          403,
          'TENANT_HEADER_MISMATCH',
          'x-tenant-id header does not match authenticated tenant'
        );
      }
      const nowSec = Math.floor(Date.now() / 1000);
      return {
        tenantId: org.id,
        actorId: `api-key:${org.id}`,
        roles: ['admin'],
        authMethod: 'api_key',
        issuedAtSec: nowSec,
        expiresAtSec: nowSec + 300,
      };
    }

    // 2. Signed Bearer token / signed API key / signed session cookie
    if (!authHeader && !apiKeyHeader && !cookieHeader) {
      throw new PostisAuthError(
        401,
        'UNAUTHENTICATED',
        'Valid Bearer token, API key, or signed session cookie is required'
      );
    }

    const principal = this.authenticateRequest(req);

    // 3. When Prisma userOrganization is available and session auth is used, verify live DB membership
    if (principal.authMethod === 'session' && this.prisma?.userOrganization) {
      const membership = await this.prisma.userOrganization.findFirst({
        where: {
          userId: principal.actorId,
          organizationId: principal.tenantId,
          disabled: false,
        },
      });
      if (!membership) {
        throw new PostisAuthError(
          403,
          'TENANT_MISMATCH',
          'Active organization membership not found for session user'
        );
      }
      return {
        ...principal,
        roles: mapPrismaRoleToPostisRole(membership.role),
      };
    }

    return principal;
  }

  private enforceAuthorization(
    principal: AuthenticatedPrincipal,
    requiredRole: PostisRole,
    requestedTenantId?: string
  ): AuthenticatedPrincipal {
    if (requestedTenantId && requestedTenantId.trim() !== principal.tenantId) {
      throw new PostisAuthError(
        403,
        'TENANT_MISMATCH',
        'Requested tenant does not match authenticated principal'
      );
    }

    const validRoles = principal.roles.filter((r) => VALID_ROLES.has(r));
    if (validRoles.length === 0) {
      throw new PostisAuthError(
        403,
        'FORBIDDEN_ROLE',
        'Authenticated principal has no valid roles assigned'
      );
    }

    const maxWeight = Math.max(...validRoles.map((r) => ROLE_WEIGHT[r]));
    if (maxWeight < ROLE_WEIGHT[requiredRole]) {
      throw new PostisAuthError(
        403,
        'FORBIDDEN_ROLE',
        `Role "${requiredRole}" or higher is required`
      );
    }

    return principal;
  }

  public authorize(
    req: AuthRequestLike,
    requiredRole: PostisRole,
    requestedTenantId?: string
  ): AuthenticatedPrincipal {
    const principal = this.authenticateRequest(req);
    return this.enforceAuthorization(
      principal,
      requiredRole,
      requestedTenantId
    );
  }

  public async authorizeAsync(
    req: AuthRequestLike,
    requiredRole: PostisRole,
    requestedTenantId?: string
  ): Promise<AuthenticatedPrincipal> {
    const principal = await this.authenticateRequestAsync(req);
    return this.enforceAuthorization(
      principal,
      requiredRole,
      requestedTenantId
    );
  }
}
