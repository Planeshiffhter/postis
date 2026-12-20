import {
  PostisAuthError,
  PostisAuthGuard,
  signPostisToken,
} from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

const TEST_SECRET = 'unit-test-hmac-secret-256bit-key';

describe('PostisAuthGuard (Fail-Closed Server-Side Auth, Tenant Isolation & RBAC)', () => {
  const guard = new PostisAuthGuard(TEST_SECRET);

  it('authenticates valid Bearer, API key, and signed session cookie credentials', () => {
    const token = signPostisToken(
      { tenantId: 'tenant-a', actorId: 'user-1', roles: ['editor'] },
      TEST_SECRET
    );
    const p1 = guard.authorize(
      { headers: { authorization: `Bearer ${token}` } },
      'editor',
      'tenant-a'
    );
    expect(p1.tenantId).toBe('tenant-a');

    const p2 = guard.authorize({ headers: { 'x-api-key': token } }, 'viewer');
    expect(p2.actorId).toBe('user-1');

    const p3 = guard.authorize(
      { headers: { cookie: `postis_session=${token}` } },
      'viewer'
    );
    expect(p3.tenantId).toBe('tenant-a');
  });

  it('returns 401 UNAUTHENTICATED with Cache-Control: no-store when only spoofable headers are sent', () => {
    try {
      guard.authorize(
        {
          headers: {
            'x-tenant-id': 'tenant-a',
            'x-actor-id': 'admin-spoof',
            'x-actor-roles': 'owner',
            'x-actor-permissions': '*',
          },
        },
        'viewer'
      );
      fail('Expected PostisAuthError');
    } catch (err) {
      expect(err).toBeInstanceOf(PostisAuthError);
      const authErr = err as PostisAuthError;
      expect(authErr.statusCode).toBe(401);
      expect(authErr.code).toBe('UNAUTHENTICATED');
      expect(authErr.toJsonResponse().headers['Cache-Control']).toBe(
        'no-store'
      );
    }
  });

  it('returns 401 UNAUTHENTICATED on tampered token signature or wrong secret', () => {
    const token = signPostisToken(
      { tenantId: 'tenant-a', actorId: 'user-1', roles: ['owner'] },
      'wrong-secret'
    );
    expect(() =>
      guard.authorize(
        { headers: { authorization: `Bearer ${token}` } },
        'viewer'
      )
    ).toThrow(PostisAuthError);
  });

  it('returns 403 TENANT_HEADER_MISMATCH when x-tenant-id contradicts authenticated tenant', () => {
    const token = signPostisToken(
      { tenantId: 'tenant-a', actorId: 'user-1', roles: ['owner'] },
      TEST_SECRET
    );
    try {
      guard.authorize(
        {
          headers: {
            authorization: `Bearer ${token}`,
            'x-tenant-id': 'tenant-b',
          },
        },
        'viewer'
      );
      fail('Expected TENANT_HEADER_MISMATCH');
    } catch (err) {
      const authErr = err as PostisAuthError;
      expect(authErr.statusCode).toBe(403);
      expect(authErr.code).toBe('TENANT_HEADER_MISMATCH');
    }
  });

  it('returns 403 TENANT_MISMATCH when requested tenant differs from authenticated principal', () => {
    const token = signPostisToken(
      { tenantId: 'tenant-a', actorId: 'user-1', roles: ['owner'] },
      TEST_SECRET
    );
    try {
      guard.authorize(
        { headers: { authorization: `Bearer ${token}` } },
        'viewer',
        'tenant-b'
      );
      fail('Expected TENANT_MISMATCH');
    } catch (err) {
      const authErr = err as PostisAuthError;
      expect(authErr.statusCode).toBe(403);
      expect(authErr.code).toBe('TENANT_MISMATCH');
    }
  });

  it('returns 403 FORBIDDEN_ROLE on empty roles array or insufficient role tier', () => {
    const emptyRoleToken = signPostisToken(
      { tenantId: 'tenant-a', actorId: 'user-empty', roles: [] },
      TEST_SECRET
    );
    try {
      guard.authorize(
        { headers: { authorization: `Bearer ${emptyRoleToken}` } },
        'viewer'
      );
      fail('Expected FORBIDDEN_ROLE for empty roles');
    } catch (err) {
      expect((err as PostisAuthError).statusCode).toBe(403);
      expect((err as PostisAuthError).code).toBe('FORBIDDEN_ROLE');
    }

    const viewerToken = signPostisToken(
      { tenantId: 'tenant-a', actorId: 'user-v', roles: ['viewer'] },
      TEST_SECRET
    );
    try {
      guard.authorize(
        { headers: { authorization: `Bearer ${viewerToken}` } },
        'editor'
      );
      fail('Expected FORBIDDEN_ROLE for viewer write');
    } catch (err) {
      expect((err as PostisAuthError).statusCode).toBe(403);
      expect((err as PostisAuthError).code).toBe('FORBIDDEN_ROLE');
    }
  });
});
