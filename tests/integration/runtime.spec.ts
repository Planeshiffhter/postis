import 'reflect-metadata';
import { randomBytes, randomUUID } from 'node:crypto';
import { INestApplication, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Redis } from 'ioredis';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import {
  PostisAuthGuard,
  signPostisToken,
  sha256Hex,
} from '@gitroom/nestjs-libraries/security/postis-auth-guard';
import {
  PostisPrismaEntityRepository,
  PrismaModelDelegate,
  PrismaQuotaLedgerDelegate,
  TenantRateLimiter,
  TenantCircuitBreaker,
  TenantResilience,
} from '@gitroom/nestjs-libraries/prod/batch1/batch1.repository';
import {
  PostisActivityController,
  ActivityGuard,
  PostisAccessController,
} from '@gitroom/backend/api/routes/prod-batch1/postis-activity.controller';
import { PostisRuntime } from '@gitroom/backend/api/routes/prod-batch1/postis-runtime';
import { readRevisions } from '../../apps/frontend/src/components/postis-prod/activity-stream';

// Same loopback boundary as qa/support.mjs in PR #83. A host override can
// redirect a URL that otherwise appears to point to a test database.
function local(name: string, protocol: string) {
  const url = new URL(process.env[name] ?? '');
  if (
    !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
    url.protocol !== protocol ||
    url.searchParams.has('host') ||
    url.searchParams.has('hostaddr')
  )
    throw new Error('Requires disposable local ' + name);
  return url.href;
}
local('DATABASE_URL', 'postgresql:');
const redisUrl = local('REDIS_URL', 'redis:');
const secret = () => randomBytes(32).toString('hex');
process.env.POSTIS_ENABLED_FEATURES = 'R12-F01';
process.env.POSTIS_AUTH_SIGNING_SECRET = secret();
process.env.POSTIS_AUDIT_HMAC_SECRET = secret();
process.env.FRONTEND_URL = 'http://localhost:4200';

@Module({
  controllers: [PostisActivityController],
  providers: [
    PrismaService,
    PostisRuntime,
    ActivityGuard,
    {
      provide: PostisAuthGuard,
      useFactory: (db: PrismaService) => new PostisAuthGuard(db),
      inject: [PrismaService],
    },
  ],
})
class IntegrationModule {}
let app: INestApplication,
  db: PrismaService,
  base: string,
  client: Redis,
  peer: Redis;
const tenantId = randomUUID(),
  other = randomUUID(),
  actorId = randomUUID(),
  featureId = 'R12-F01';
const key = secret();
const authorization =
  'Bearer ' +
  signPostisToken(
    { tenantId, actorId, roles: ['admin'] },
    process.env.POSTIS_AUTH_SIGNING_SECRET
  );
const repo = new PostisPrismaEntityRepository<{ caption: string }>(
  featureId,
  'postis.test.v1',
  () => db.postisCoreF01SocialSchedule as unknown as PrismaModelDelegate,
  () => db.postisTenantQuotaLedger as unknown as PrismaQuotaLedgerDelegate
);
function create(
  idempotencyKey: string,
  tenant: string = tenantId,
  quotaLimit = 100
) {
  return repo.createIdempotent({
    tenantId: tenant,
    idempotencyKey,
    status: 'SCHEDULED',
    payload: { caption: 'internal' },
    latencyMs: 1,
    degradedFallback: false,
    quotaLimit,
  });
}
function update(id: string, expectedVersion: number) {
  return repo.updateOptimistic({
    id,
    tenantId,
    expectedVersion,
    status: 'PAUSED',
    payload: { caption: 'changed' },
    latencyMs: 1,
    degradedFallback: false,
  });
}
beforeAll(async () => {
  app = await NestFactory.create(IntegrationModule, {
    logger: false,
    abortOnError: false,
  });
  await app.listen(0, '127.0.0.1');
  base = (await app.getUrl()) + '/api/v2/postis/activity';
  db = app.get(PrismaService);
  client = new Redis(redisUrl);
  peer = new Redis(redisUrl);
  await db.organization.create({
    data: {
      id: tenantId,
      name: 'integration',
      postisApiKeyHash: sha256Hex(key),
      users: {
        create: {
          role: 'ADMIN',
          user: {
            create: {
              id: actorId,
              email: actorId + '@example.invalid',
              providerName: 'LOCAL',
              timezone: 0,
            },
          },
        },
      },
    },
  });
});
afterAll(async () => {
  client?.disconnect();
  peer?.disconnect();
  try {
    if (db) {
      const where = { tenant_id: { in: [tenantId, other] } };
      await db.postisRevision.deleteMany({ where });
      await db.postisTenantQuotaLedger.deleteMany({ where });
      await db.postisCoreF01SocialSchedule.deleteMany({ where });
      await db.userOrganization.deleteMany({ where: { userId: actorId } });
      await db.user.deleteMany({ where: { id: actorId } });
      await db.organization.deleteMany({ where: { id: tenantId } });
    }
  } finally {
    await app?.close();
  }
});
it('serializes concurrent duplicates and reserves the final quota atomically', async () => {
  const copies = await Promise.all(
    Array.from({ length: 8 }, () => create('key'))
  );
  expect(copies.filter((c) => !c.deduplicated)).toHaveLength(1);
  expect(new Set(copies.map((c) => c.record.id)).size).toBe(1);
  expect(await repo.getQuotaConsumed(tenantId)).toBe(1);
  const outcomes = await Promise.allSettled(
    ['one', 'two'].map((k) => create(k, other, 1))
  );
  expect(outcomes.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
  expect(outcomes).toContainEqual(
    expect.objectContaining({
      status: 'rejected',
      reason: expect.objectContaining({ statusCode: 429 }),
    })
  );
  expect(await repo.getQuotaConsumed(other)).toBe(1);
  await expect(
    repo.getById(other, copies[0].record.id)
  ).resolves.toBeUndefined();
});
it('rejects illegal quota values and an empty key before any write', async () => {
  await expect(create('')).rejects.toMatchObject({ statusCode: 400 });
  await expect(create('negative', tenantId, -1)).rejects.toMatchObject({
    statusCode: 400,
  });
});
it('verifies all versions, rejects stale writes, and retains charges after deletion', async () => {
  const { record: r } = await create('history');
  await update(r.id, 1);
  await expect(update(r.id, 1)).rejects.toMatchObject({
    code: 'VERSION_CONFLICT',
  });
  expect((await repo.getById(tenantId, r.id))?.version).toBe(2);
  expect((await repo.listByTenant(tenantId)).some((x) => x.id === r.id)).toBe(
    true
  );
  const units = await repo.getQuotaConsumed(tenantId);
  expect((await repo.deleteEntity(tenantId, r.id)).quotaConsumed).toBe(units);
  expect(await repo.getById(tenantId, r.id)).toBeUndefined();
  await expect(create('history')).rejects.toMatchObject({
    code: 'KEY_RETIRED',
  });
  await expect(update(r.id, 3)).rejects.toMatchObject({ statusCode: 404 });
});
it('rolls back the entity and charge on failed revision insertion', async () => {
  const suffix = actorId.replace(/-/g, '');
  const fn = 'test_reject_' + suffix;
  const failingKey = 'rollback-' + suffix;
  await db.$executeRawUnsafe(
    `CREATE FUNCTION ${fn}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.tenant_id='${tenantId}' THEN RAISE EXCEPTION 'rollback test'; END IF; RETURN NEW; END; $$`
  );
  try {
    await db.$executeRawUnsafe(
      `CREATE TRIGGER ${fn} BEFORE INSERT ON postis_revision FOR EACH ROW EXECUTE FUNCTION ${fn}()`
    );
    const before = await repo.getQuotaConsumed(tenantId);
    await expect(create(failingKey)).rejects.toThrow();
    expect(await repo.getQuotaConsumed(tenantId)).toBe(before);
    expect(
      await db.postisCoreF01SocialSchedule.count({
        where: { tenant_id: tenantId, idempotency_key: failingKey },
      })
    ).toBe(0);
  } finally {
    await db.$executeRawUnsafe(`DROP FUNCTION ${fn}() CASCADE`);
  }
});
it('detects tampered historical and current state', async () => {
  const { record: r } = await create('proof');
  await update(r.id, 1);
  await db.postisRevision.updateMany({
    where: { entity_id: r.id, version: 1 },
    data: { proof: '0'.repeat(64) },
  });
  await expect(repo.getById(tenantId, r.id)).rejects.toMatchObject({
    code: 'AUDIT_HMAC_MISMATCH',
  });
  const { record: s } = await create('payload');
  await db.postisCoreF01SocialSchedule.update({
    where: { id: s.id },
    data: { payload_json: { caption: 'tampered' } },
  });
  await expect(update(s.id, 1)).rejects.toMatchObject({
    code: 'AUDIT_HMAC_MISMATCH',
  });
});
it('shares the token bucket, sliding window and degradation across Redis clients', async () => {
  const tenant = randomUUID();
  const a = new TenantRateLimiter(client, 2, 1),
    b = new TenantRateLimiter(peer, 2, 1);
  await a.consumeOrThrow(tenant, 2);
  await expect(b.consumeOrThrow(tenant)).rejects.toMatchObject({
    statusCode: 429,
  });
  await b.consumeOrThrow(randomUUID());
  const first = new TenantCircuitBreaker(client, 2),
    second = new TenantCircuitBreaker(peer, 2);
  expect(await first.recordFailure(tenant)).toBe(false);
  expect(await second.recordFailure(tenant)).toBe(true);
  expect(await first.isOpen(tenant)).toBe(true);
  await second.reset(tenant);
  expect(await first.isOpen(tenant)).toBe(false);
  const primary = new TenantResilience(client),
    replica = new TenantResilience(peer);
  await primary.setDegraded(tenant, true);
  expect(await replica.isDegraded(tenant)).toBe(true);
  await replica.setDegraded(tenant, false);
  expect(await primary.isDegraded(tenant)).toBe(false);
});
it('enforces HTTP identity, checks revoked membership and hides payloads', async () => {
  const anon = await fetch(base, { headers: { 'x-actor-id': actorId } });
  expect(anon.status).toBe(401);
  expect(anon.headers.get('cache-control')).toContain('no-store');
  const ok = await fetch(base, { headers: { authorization } });
  expect(ok.status).toBe(200);
  const rows = await ok.json();
  expect(rows.length).toBeGreaterThan(0);
  expect(rows[0]).not.toHaveProperty('payload_json');
  expect((await fetch(base, { headers: { 'x-api-key': key } })).status).toBe(
    200
  );
  expect(
    (await fetch(base, { headers: { 'x-api-key': sha256Hex(key) } })).status
  ).toBe(401);
  await db.userOrganization.updateMany({
    where: { userId: actorId },
    data: { disabled: true },
  });
  try {
    expect((await fetch(base, { headers: { authorization } })).status).toBe(
      403
    );
  } finally {
    await db.userOrganization.updateMany({
      where: { userId: actorId },
      data: { disabled: false },
    });
  }
});
it('rotates and revokes a scoped key only for an active workspace admin', async () => {
  const access = new PostisAccessController(db);
  const req = {
    user: { id: actorId },
    org: { id: tenantId },
    headers: { origin: process.env.FRONTEND_URL },
  };
  await expect(
    access.rotate({ ...req, headers: { origin: 'https://other.invalid' } })
  ).rejects.toThrow();
  const { token } = await access.session(req);
  expect(
    (await fetch(base, { headers: { authorization: 'Bearer ' + token } }))
      .status
  ).toBe(200);
  const { apiKey } = await access.rotate(req);
  expect((await fetch(base, { headers: { 'x-api-key': key } })).status).toBe(
    401
  );
  expect((await fetch(base, { headers: { 'x-api-key': apiKey } })).status).toBe(
    200
  );
  await access.revoke(req);
  expect((await fetch(base, { headers: { 'x-api-key': apiKey } })).status).toBe(
    401
  );
});
it('streams committed revisions over real HTTP, excludes other tenants and releases Redis subscriptions', async () => {
  const { record: r } = await create('stream');
  const url = (id: string) => base + '/' + featureId + '/' + id + '/stream';
  const alien = (await repo.listByTenant(other))[0];
  expect(
    (await fetch(url(alien.id), { headers: { authorization } })).status
  ).toBe(404);
  const stream = await fetch(url(r.id), {
    headers: { authorization, Accept: 'text/event-stream' },
    signal: AbortSignal.timeout(15000),
  });
  const seen: number[] = [];
  const received = readRevisions(stream, (rev) => {
    seen.push(rev.version);
    if (rev.version === 1) void update(r.id, 1);
    if (rev.version === 2) void repo.deleteEntity(tenantId, r.id);
  });
  await received;
  expect(seen).toEqual([1, 2, 3]);
});
