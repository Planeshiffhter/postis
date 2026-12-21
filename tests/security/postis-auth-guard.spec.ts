import {
  PostisAuthError,
  PostisAuthGuard,
  PostisRole,
  sha256Hex,
  signPostisToken,
} from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';
import { randomBytes } from 'node:crypto';

const key = randomBytes(32).toString('hex');
const apiKey = randomBytes(32).toString('base64url');
const member = {
  userId: 'a',
  organizationId: 'org',
  disabled: false,
  role: 'USER',
};
const lookup = jest.fn(async () => member);
const organization = jest.fn(
  async ({ where }: { where: Record<string, unknown> }) =>
    where.postisApiKeyHash === sha256Hex(apiKey) ? { id: 'org' } : null
);
const guard = new PostisAuthGuard(key, {
  organization: { findFirst: organization },
  userOrganization: { findFirst: lookup },
});
const token = (roles: PostisRole[] = ['editor'], session = false) =>
  signPostisToken(
    {
      tenantId: 'org',
      actorId: 'a',
      roles,
      authMethod: session ? 'session' : 'bearer',
    },
    key
  );
const bearer = (raw = token()) => ({
  headers: { authorization: 'Bearer ' + raw },
});
describe('Postis credentials', () => {
  it('uses active database membership for bearer and session tokens', async () => {
    await expect(
      guard.authorizeAsync(bearer(), 'editor', 'org')
    ).resolves.toMatchObject({ actorId: 'a' });
    await expect(
      guard.authorizeAsync(
        { headers: { cookie: 'postis_session=' + token(['viewer'], true) } },
        'viewer'
      )
    ).resolves.toMatchObject({ authMethod: 'session' });
    expect(lookup).toHaveBeenCalledTimes(2);
  });
  it('rejects absent or revoked membership and wrong organization', async () => {
    await expect(
      new PostisAuthGuard(key).authorizeAsync(bearer(), 'viewer')
    ).rejects.toMatchObject({ statusCode: 403 });
    for (const override of [
      { disabled: true },
      { organizationId: 'other' },
      { userId: 'other' },
    ]) {
      lookup.mockResolvedValueOnce({ ...member, ...override });
      await expect(
        guard.authorizeAsync(bearer(), 'viewer')
      ).rejects.toMatchObject({ code: 'TENANT_MISMATCH' });
    }
  });
  it('does not grant stale roles or silently promote a restricted token', async () => {
    for (const roles of [['owner'], ['viewer'], []] as PostisRole[][]) {
      await expect(
        guard.authorizeAsync(bearer(token(roles)), 'admin')
      ).rejects.toMatchObject({ code: 'FORBIDDEN_ROLE' });
    }
    await expect(
      guard.authorizeAsync(bearer(token(['viewer'])), 'editor')
    ).rejects.toMatchObject({ code: 'FORBIDDEN_ROLE' });
  });
  it('rejects spoofed identity and prevents caching the error', async () => {
    const r = guard.authorizeAsync(
      {
        headers: {
          'x-tenant-id': 'org',
          'x-actor-id': 'a',
          'x-actor-roles': 'owner',
          'x-actor-permissions': '*',
        },
      },
      'viewer'
    );
    await expect(r).rejects.toBeInstanceOf(PostisAuthError);
    await expect(r).rejects.toMatchObject({
      statusCode: 401,
      headers: { 'Cache-Control': 'no-store' },
    });
  });
  it('rejects tampered, malformed, expired and ambiguous credentials', async () => {
    const valid = token();
    for (const headers of [
      { authorization: 'Bearer invalid' },
      { authorization: 'Bearer ' + valid + '!' },
      { authorization: ['one', 'two'] },
      { authorization: 'Bearer ' + valid, 'x-api-key': apiKey },
      { cookie: 'postis_session=' + valid },
    ]) {
      await expect(
        guard.authorizeAsync({ headers }, 'viewer')
      ).rejects.toMatchObject({ statusCode: 401 });
    }
    jest.useFakeTimers();
    try {
      const signed = token();
      jest.advanceTimersByTime(900000);
      await expect(
        guard.authorizeAsync(bearer(signed), 'viewer')
      ).rejects.toMatchObject({ statusCode: 401 });
    } finally {
      jest.useRealTimers();
    }
  });
  it('rejects a mismatched header and an unrelated body tenant', async () => {
    await expect(
      guard.authorizeAsync(
        { headers: { ...bearer().headers, 'X-Tenant-Id': 'b' } },
        'viewer'
      )
    ).rejects.toMatchObject({ code: 'TENANT_HEADER_MISMATCH' });
    await expect(
      guard.authorizeAsync(bearer(), 'editor', 'b')
    ).rejects.toMatchObject({ code: 'TENANT_MISMATCH' });
  });
  it('only looks up the digest of the scoped API key', async () => {
    const request = { headers: { 'x-api-key': apiKey } };
    await expect(
      guard.authorizeAsync(request, 'editor')
    ).resolves.toMatchObject({ authMethod: 'api_key' });
    expect(organization).toHaveBeenCalledWith({
      where: { postisApiKeyHash: sha256Hex(apiKey), deletedAt: null },
    });
    await expect(guard.authorizeAsync(request, 'admin')).rejects.toMatchObject({
      statusCode: 403,
    });
    await expect(
      guard.authorizeAsync(
        { headers: { 'x-api-key': sha256Hex(apiKey) } },
        'viewer'
      )
    ).rejects.toMatchObject({ statusCode: 401 });
    await expect(
      guard.authorizeAsync(
        { headers: { ...request.headers, 'x-tenant-id': 'other' } },
        'viewer'
      )
    ).rejects.toMatchObject({ statusCode: 403 });
  });
});
