import 'reflect-metadata';
import { randomBytes, randomUUID } from 'node:crypto';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import {
  PostisAuthGuard,
  signPostisToken,
} from '@gitroom/nestjs-libraries/security/postis-auth-guard';
import { PostisRuntime } from '@gitroom/backend/api/routes/prod-batch1/postis-runtime';
import { R12F02ViralHookStudioService } from '@gitroom/nestjs-libraries/prod/batch1/r12_f02_viral_hook_studio.service';
import { R12F02ViralHookStudioController } from '@gitroom/backend/api/routes/prod-batch1/r12-f02.controller';

import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ActivityGuard } from '@gitroom/backend/api/routes/prod-batch1/postis-activity.controller';
import { TenantResilience } from '@gitroom/nestjs-libraries/prod/batch1/batch1.repository';
import { Redis } from 'ioredis';
@Module({
  controllers: [R12F02ViralHookStudioController],
  providers: [
    PrismaService,
    PostisRuntime,
    ActivityGuard,
    R12F02ViralHookStudioService,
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
    POSTIS_ENABLED_FEATURES: 'R12-F02',
    POSTIS_AUTH_SIGNING_SECRET: signing,
    POSTIS_AUDIT_HMAC_SECRET: randomBytes(32).toString('hex'),
  });
  const tenantId = randomUUID(),
    other = randomUUID(),
    actorId = randomUUID(),
    key = randomUUID();
  const app = await NestFactory.create(TestModule, {
    logger: false,
    abortOnError: false,
  });
  const db = app.get(PrismaService);
  const cache = new Redis(cacheUrl.href);
  try {
    await app.listen(0, '127.0.0.1');
    const base = (await app.getUrl()) + '/api/v2/postis/viral-hooks';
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
      topic: 'New tools',
      platform: 'x' as const,
      nodes: [
        { nodeId: 'a', body: 'How to prepare?' },
        { nodeId: 'b', body: 'Step 1: plan.' },
      ],
      edges: [{ from: 'a', to: 'b' }],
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
    delete process.env.POSTIS_R38_URL;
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
    expect(row.payload.topologicalOrder).toEqual(['a', 'b']);
    expect(row.payload.generationMode).toBe('LOCAL_HEURISTIC_FALLBACK');

    const url = '/' + row.id;
    expect((await send(url, 'GET', null, token(other, 'admin'))).status).toBe(
      404
    );
    const change = { ...{ topic: 'Revised draft' }, expectedVersion: 1 };
    expect((await send(url, 'PATCH', change)).status).toBe(200);
    expect((await send(url, 'PATCH', change)).status).toBe(409);
    const current = await send(url, 'GET');
    expect(current.status).toBe(200);
    const updated = (await current.json()).data;
    expect(updated.version).toBe(2);
    const where = { tenant_id: tenantId, id: row.id };
    await db.postisCoreF02ViralHookThread.updateMany({
      where,
      data: { audit_checksum: 'corrupt' },
    });
    expect((await send(url, 'GET')).status).toBe(409);
    await db.postisCoreF02ViralHookThread.updateMany({
      where,
      data: { audit_checksum: updated.auditChecksum },
    });
    const approve = await send(url, 'PATCH', {
      expectedVersion: 2,
      status: 'APPROVED',
    });
    expect((await approve.json()).data.status).toBe('APPROVED');
    expect(
      (
        await send(url, 'PATCH', {
          expectedVersion: 3,
          edges: [
            { from: 'a', to: 'b' },
            { from: 'b', to: 'a' },
          ],
        })
      ).status
    ).toBe(400);
    const revision = await send(url, 'PATCH', {
      expectedVersion: 3,
      nodes: [
        { nodeId: 'a', body: 'New headline' },
        { nodeId: 'b', body: 'New second post' },
      ],
      status: 'APPROVED',
    });
    expect((await revision.json()).data).toMatchObject({
      status: 'DRAFT',
      version: 4,
      payload: { generationMode: 'MANUAL_EDIT' },
    });
    expect((await send(url, 'DELETE')).status).toBe(200);

    expect((await send()).status).toBe(409);
    expect((await send(url, 'GET')).status).toBe(404);
    const transport = global.fetch;
    process.env.POSTIS_R38_URL = 'https://r38.example.invalid';
    process.env.POSTIS_R38_TOKEN = randomUUID();
    jest.spyOn(global, 'fetch').mockImplementation(async (target, options) => {
      if (String(target) !== process.env.POSTIS_R38_URL)
        return transport(target, options);
      const request = JSON.parse(String(options.body));
      return Response.json({
        nodes: request.nodes.map((n: { nodeId: string }) => ({
          nodeId: n.nodeId,
          body: 'Generated ' + n.nodeId,
        })),
      });
    });
    const generated = await send('', 'POST', input, admin, randomUUID());
    expect((await generated.json()).data.record.payload).toMatchObject({
      generationMode: 'R38_LIVE',
      nodes: [{ body: 'Generated a' }, { body: 'Generated b' }],
    });
  } finally {
    delete process.env.POSTIS_R38_URL;
    delete process.env.POSTIS_R38_TOKEN;
    jest.restoreAllMocks();
    cache.disconnect();
    try {
      const where = { tenant_id: tenantId };
      await db.$transaction([
        db.postisRevision.deleteMany({ where }),
        db.postisTenantQuotaLedger.deleteMany({ where }),
        db.postisCoreF02ViralHookThread.deleteMany({ where }),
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
