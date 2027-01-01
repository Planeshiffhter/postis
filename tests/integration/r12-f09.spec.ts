import 'reflect-metadata';
import {
  AuthzedGrpc,
  scopedReference,
} from '@gitroom/nestjs-libraries/prod/batch2/authzed-grpc';
import { permissionServer } from './authzed-fixture';
import { randomBytes, randomUUID } from 'node:crypto';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import {
  PostisAuthGuard,
  signPostisToken,
} from '@gitroom/nestjs-libraries/security/postis-auth-guard';
import { PostisRuntime } from '@gitroom/backend/api/routes/prod-batch1/postis-runtime';
import { R12F09RebacTenantIsolationService } from '@gitroom/nestjs-libraries/prod/batch2/r12_f09_rebac_tenant_isolation.service';
import { R12F09RebacTenantIsolationController } from '@gitroom/backend/api/routes/prod-batch2/r12-f09.controller';

import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ActivityGuard } from '@gitroom/backend/api/routes/prod-batch1/postis-activity.controller';
import { TenantResilience } from '@gitroom/nestjs-libraries/prod/batch1/batch1.repository';
import { Redis } from 'ioredis';
let provider: AuthzedGrpc;
@Module({
  controllers: [R12F09RebacTenantIsolationController],
  providers: [
    { provide: AuthzedGrpc, useFactory: () => provider },
    PrismaService,
    PostisRuntime,
    ActivityGuard,
    R12F09RebacTenantIsolationService,
    {
      provide: PostisAuthGuard,
      useFactory: (db: PrismaService) => new PostisAuthGuard(db),
      inject: [PrismaService],
    },
  ],
})
class TestModule {}

it('enforces live roles and isolates atomic, signed revisions, replays and tombstones over HTTP', async () => {
  const dbUrl = new URL(process.env.DATABASE_URL);
  const cacheUrl = new URL(process.env.REDIS_URL);
  if (
    ![dbUrl, cacheUrl].every(
      (u) =>
        ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) && !u.search
    ) ||
    !dbUrl.pathname.endsWith('_test')
  )
    throw new Error('Requires disposable local services');
  const signing = randomBytes(32).toString('hex');
  Object.assign(process.env, {
    POSTIS_ENABLED_FEATURES: 'R12-F09',
    POSTIS_AUTH_SIGNING_SECRET: signing,
    POSTIS_AUDIT_HMAC_SECRET: randomBytes(32).toString('hex'),
  });
  const tenantId = randomUUID(),
    other = randomUUID(),
    actorId = randomUUID(),
    key = randomUUID();
  const credential = randomUUID();
  const endpoint = await permissionServer(credential);
  provider = endpoint.client;
  process.env.POSTIS_AUTHZED_TOKEN = credential;
  const app = await NestFactory.create(TestModule, {
    logger: false,
    abortOnError: false,
  });
  const db = app.get(PrismaService);
  const cache = new Redis(cacheUrl.href);
  try {
    await app.listen(0, '127.0.0.1');
    const base = (await app.getUrl()) + '/api/v2/postis/rebac';
    await db.organization.create({
      data: {
        id: tenantId,
        name: 'integration',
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
    await db.organization.create({
      data: {
        id: other,
        name: 'other',
        users: {
          create: { role: 'ADMIN', user: { connect: { id: actorId } } },
        },
      },
    });
    const token = (id: string, role: 'admin' | 'viewer') =>
      'Bearer ' +
      signPostisToken({ tenantId: id, actorId, roles: [role] }, signing);
    const admin = token(tenantId, 'admin');
    const input = {
      subject: actorId,
      objectType: 'document',
      objectId: '42',
      relation: 'read' as const,
    };
    const send = (
      suffix = '',
      method = 'POST',
      body: unknown = input,
      authorization = admin,
      idempotencyKey: string = key
    ) =>
      fetch(base + suffix, {
        method,
        headers: {
          authorization,
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body:
          method === 'GET' || method === 'DELETE'
            ? undefined
            : JSON.stringify(body),
      });
    expect((await fetch(base)).status).toBe(401);
    expect(
      (await send('', 'POST', input, token(tenantId, 'viewer'))).status
    ).toBe(403);
    expect((await send('', 'POST', { ...input, tenantId: other })).status).toBe(
      403
    );
    const capacity = new TenantResilience(cache);
    await capacity.setDegraded(tenantId, true);
    expect((await send()).status).toBe(503);
    await capacity.setDegraded(tenantId, false);
    endpoint.state.unavailable = true;
    expect((await send()).status).toBe(503);
    endpoint.state.unavailable = false;
    endpoint.state.permission = 3;
    expect((await send()).status).toBe(503);
    endpoint.state.permission = 2;
    const results = await Promise.all([send(), send()]);
    expect(results.map((r) => r.status)).toEqual([201, 201]);
    const pair = await Promise.all(
      results.map(async (r) => (await r.json()).data)
    );
    expect(pair.filter((p) => p.deduplicated)).toHaveLength(1);
    const row = pair[0].record;
    expect(pair[1].record.id).toBe(row.id);
    expect(
      await db.postisTenantQuotaLedger.count({ where: { tenant_id: tenantId } })
    ).toBe(1);
    expect(row.payload.allowed).toBe(true);
    expect(row.payload.zedToken).toMatch(/^revision-[23]$/);
    expect(endpoint.state.requests[endpoint.state.requests.length - 1]).toEqual(
      {
        consistency: { fullyConsistent: true },
        resource: {
          objectType: 'document',
          objectId: scopedReference(tenantId, '42'),
        },
        permission: 'read',
        subject: {
          object: {
            objectType: 'user',
            objectId: scopedReference(tenantId, actorId),
          },
        },
      }
    );
    endpoint.state.permission = 1;
    expect((await send()).status).toBe(409);
    const checks = endpoint.state.requests.length;
    const denied = await send('', 'POST', input, admin, randomUUID());
    expect((await denied.json()).data.record.payload.allowed).toBe(false);
    endpoint.state.permission = 2;
    expect(endpoint.state.requests).toHaveLength(checks);
    process.env.POSTIS_REBAC_MODE = 'standalone';
    process.env.POSTIS_REBAC_POLICY = JSON.stringify([
      {
        tenantId,
        role: 'admin',
        relation: 'read',
        objectType: 'document',
        objectId: '42',
      },
    ]);
    const local = await send('', 'POST', input, admin, randomUUID());
    expect((await local.json()).data.record.payload).toMatchObject({
      allowed: true,
      evaluationEngine: 'STANDALONE_RBAC',
    });
    const outside = await send(
      '',
      'POST',
      { ...input, objectId: '43' },
      admin,
      randomUUID()
    );
    expect((await outside.json()).data.record.payload.allowed).toBe(false);
    delete process.env.POSTIS_REBAC_MODE;
    delete process.env.POSTIS_REBAC_POLICY;
    const url = '/' + row.id;
    expect((await send(url, 'GET', null, token(other, 'admin'))).status).toBe(
      404
    );
    const change = { ...{ status: 'REVOKED' }, expectedVersion: 1 };
    expect((await send(url, 'PATCH', change)).status).toBe(200);
    expect((await send(url, 'PATCH', change)).status).toBe(409);
    const current = await send(url, 'GET');
    expect(current.status).toBe(200);
    const updated = (await current.json()).data;
    expect(updated.version).toBe(2);
    const where = { tenant_id: tenantId, id: row.id };
    await db.postisReliabilityIncidentsF09.updateMany({
      where,
      data: { audit_checksum: 'corrupt' },
    });
    expect((await send(url, 'GET')).status).toBe(409);
    await db.postisReliabilityIncidentsF09.updateMany({
      where,
      data: { audit_checksum: updated.auditChecksum },
    });
    expect((await send(url, 'DELETE')).status).toBe(200);

    expect((await send()).status).toBe(409);
    expect((await send(url, 'GET')).status).toBe(404);
  } finally {
    delete process.env.POSTIS_REBAC_MODE;
    delete process.env.POSTIS_REBAC_POLICY;
    endpoint.close();
    delete process.env.POSTIS_AUTHZED_TOKEN;
    cache.disconnect();
    try {
      const where = { tenant_id: tenantId };
      await db.$transaction([
        db.postisRevision.deleteMany({ where }),
        db.postisTenantQuotaLedger.deleteMany({ where }),
        db.postisReliabilityIncidentsF09.deleteMany({ where }),
        db.userOrganization.deleteMany({ where: { userId: actorId } }),
        db.user.deleteMany({ where: { id: actorId } }),
        db.organization.deleteMany({
          where: { id: { in: [tenantId, other] } },
        }),
      ]);
    } finally {
      await app.close();
    }
  }
});
