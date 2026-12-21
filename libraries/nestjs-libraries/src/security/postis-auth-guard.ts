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
    }) => Promise<{ id: string } | null>;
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

export function mapPrismaRoleToPostisRole(dbRole: string): PostisRole[] {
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
      if (Array.isArray(val))
        throw new PostisAuthError(
          401,
          'UNAUTHENTICATED',
          'Ambiguous authentication header'
        );
      return val;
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

    if (
      headerB64 !==
        Buffer.from(
          JSON.stringify({ alg: 'HS256', typ: 'POSTIS-AUTH' })
        ).toString('base64url') ||
      !constantTimeEquals(sigB64, expectedSig)
    ) {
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
      !Number.isSafeInteger(claims.expiresAtSec) ||
      !Number.isSafeInteger(claims.issuedAtSec) ||
      claims.issuedAtSec > nowSec + 30 ||
      claims.expiresAtSec <= claims.issuedAtSec ||
      claims.expiresAtSec - claims.issuedAtSec > 3600 ||
      !['bearer', 'session', 'api_key'].includes(claims.authMethod) ||
      !claims.roles.every((r) => VALID_ROLES.has(r)) ||
      claims.expiresAtSec <= nowSec
    ) {
      throw new PostisAuthError(
        401,
        'UNAUTHENTICATED',
        'Expired or incomplete auth claims'
      );
    }

    return claims;
  }

  private authenticateRequest(req: AuthRequestLike): AuthenticatedPrincipal {
    const authHeader = getHeader(req.headers, 'authorization');
    const cookieHeader = getHeader(req.headers, 'cookie');

    let rawToken: string | undefined;
    if (authHeader && /^Bearer\s+.+/i.test(authHeader.trim())) {
      rawToken = authHeader
        .trim()
        .replace(/^Bearer\s+/i, '')
        .trim();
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

  public async authenticateRequestAsync(
    req: AuthRequestLike
  ): Promise<AuthenticatedPrincipal> {
    const apiKey = getHeader(req.headers, 'x-api-key')?.trim();
    const auth = getHeader(req.headers, 'authorization');
    const session = /(?:^|;\s*)postis_session=/.test(
      getHeader(req.headers, 'cookie') ?? ''
    );
    if (Number(!!apiKey) + Number(!!auth) + Number(session) !== 1) {
      throw new PostisAuthError(
        401,
        'UNAUTHENTICATED',
        'Exactly one credential is required'
      );
    }
    if (apiKey) {
      if (
        !this.prisma?.organization ||
        apiKey.length < 32 ||
        apiKey.length > 256
      )
        throw new PostisAuthError(401, 'UNAUTHENTICATED', 'Invalid API key');
      const org = await this.prisma.organization.findFirst({
        where: { postisApiKeyHash: sha256Hex(apiKey), deletedAt: null },
      });
      if (!org)
        throw new PostisAuthError(
          401,
          'UNAUTHENTICATED',
          'Invalid or revoked API key'
        );
      const requested = getHeader(req.headers, 'x-tenant-id');
      if (requested && requested.trim() !== org.id)
        throw new PostisAuthError(
          403,
          'TENANT_HEADER_MISMATCH',
          'Invalid tenant'
        );
      const now = Math.floor(Date.now() / 1000);
      return {
        tenantId: org.id,
        actorId: 'api-key:' + org.id,
        roles: ['editor'],
        authMethod: 'api_key',
        issuedAtSec: now,
        expiresAtSec: now + 300,
      };
    }
    const principal = this.authenticateRequest(req);
    if (principal.authMethod !== (session ? 'session' : 'bearer'))
      throw new PostisAuthError(
        401,
        'UNAUTHENTICATED',
        'Wrong credential type'
      );
    const member = await this.prisma?.userOrganization?.findFirst({
      where: {
        userId: principal.actorId,
        organizationId: principal.tenantId,
        disabled: false,
        organization: { deletedAt: null },
        user: { activated: true, deletedAt: null },
      },
    });
    if (
      !member ||
      member.disabled ||
      member.userId !== principal.actorId ||
      member.organizationId !== principal.tenantId
    )
      throw new PostisAuthError(
        403,
        'TENANT_MISMATCH',
        'Active membership required'
      );
    const cap = mapPrismaRoleToPostisRole(member.role)[0];
    const roles = principal.roles.map((role) =>
      ROLE_WEIGHT[role] <= ROLE_WEIGHT[cap] ? role : cap
    );
    return { ...principal, roles };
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
