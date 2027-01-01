import 'reflect-metadata';
import { firstValueFrom, filter, timeout } from 'rxjs';
import { deliveryKey } from '@gitroom/nestjs-libraries/prod/batch1/social-delivery';
import { randomBytes, randomUUID } from 'node:crypto';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import {
  PostisAuthGuard,
  signPostisToken,
} from '@gitroom/nestjs-libraries/security/postis-auth-guard';
import { PostisRuntime } from '@gitroom/backend/api/routes/prod-batch1/postis-runtime';
import { R12F01SocialSchedulerService } from '@gitroom/nestjs-libraries/prod/batch1/r12_f01_social_scheduler.service';
import { R12F01SocialSchedulerController } from '@gitroom/backend/api/routes/prod-batch1/r12-f01.controller';

import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ActivityGuard } from '@gitroom/backend/api/routes/prod-batch1/postis-activity.controller';
import { TenantResilience } from '@gitroom/nestjs-libraries/prod/batch1/batch1.repository';
import { Redis } from 'ioredis';
@Module({
  controllers: [R12F01SocialSchedulerController],
  providers: [
    PrismaService,
    PostisRuntime,
    ActivityGuard,
    R12F01SocialSchedulerService,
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
    POSTIS_ENABLED_FEATURES: 'R12-F01',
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
    const base = (await app.getUrl()) + '/api/v2/postis/social-scheduler';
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
      campaignName: 'Launch',
      content: 'New release',
      networks: ['linkedin', 'x'],
      dependencies: [{ from: 'x', to: 'linkedin' }],
      scheduledAtIso: '2035-03-16T10:00:00Z',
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
    await app
      .get(R12F01SocialSchedulerService)
      .setNetworkCooldown(tenantId, 'x', 60000);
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
    expect(row.payload.executionOrder).toEqual(['x', 'linkedin']);
    expect(row.payload.channelPlans[0].status).toBe('COOLDOWN_DEFERRED');

    const url = '/' + row.id;
    expect((await send(url, 'GET', null, token(other, 'admin'))).status).toBe(
      404
    );
    const change = { ...{ status: 'PAUSED' }, expectedVersion: 1 };
    expect((await send(url, 'PATCH', change)).status).toBe(200);
    expect((await send(url, 'PATCH', change)).status).toBe(409);
    const current = await send(url, 'GET');
    expect(current.status).toBe(200);
    const updated = (await current.json()).data;
    expect(updated.version).toBe(2);
    const where = { tenant_id: tenantId, id: row.id };
    await db.postisCoreF01SocialSchedule.updateMany({
      where,
      data: { audit_checksum: 'corrupt' },
    });
    expect((await send(url, 'GET')).status).toBe(409);
    await db.postisCoreF01SocialSchedule.updateMany({
      where,
      data: { audit_checksum: updated.auditChecksum },
    });
    expect((await send(url, 'DELETE')).status).toBe(200);

    expect((await send()).status).toBe(409);
    expect((await send(url, 'GET')).status).toBe(404);
    const original = global.fetch;
    const deliveries: string[] = [];
    const keys: string[] = [];
    process.env.POSTIS_PUBLISH_URL = 'https://delivery.example.invalid';
    process.env.POSTIS_PUBLISH_TOKEN = randomUUID();
    jest.spyOn(global, 'fetch').mockImplementation(async (target, options) => {
      if (String(target) !== process.env.POSTIS_PUBLISH_URL)
        return original(target, options);
      const request = JSON.parse(String(options.body));
      deliveries.push(request.network);
      keys.push((options.headers as Record<string, string>)['Idempotency-Key']);
      if (deliveries.length === 1) throw new Error('Provider timeout');
      return Response.json({ postId: 'posted-' + request.network });
    });
    await app
      .get(R12F01SocialSchedulerService)
      .setNetworkCooldown(tenantId, 'x', 0);
    const freeze = 'postis:freeze:' + encodeURIComponent(tenantId);
    await cache.set(freeze, '1', 'PX', 1700);
    const next = await send(
      '',
      'POST',
      { ...input, scheduledAtIso: new Date().toISOString() },
      admin,
      randomUUID()
    );
    const published = (await next.json()).data.record;
    await app.get(PostisRuntime).publishPending();
    const revision = await firstValueFrom(
      app
        .get(PostisRuntime)
        .watch(tenantId, 'R12-F01', published.id, async () => {
          await app
            .get(PostisAuthGuard)
            .authorizeAsync(
              { headers: { authorization: admin } },
              'viewer',
              tenantId
            );
        })
        .pipe(
          filter(
            (event) =>
              event.type === 'revision' &&
              (event.data as { status: string }).status === 'PUBLISHED'
          ),
          timeout(15000)
        )
    );
    expect(revision.data).toEqual({ status: 'PUBLISHED', version: 3 });
    expect(await cache.exists(freeze)).toBe(0);
    expect(deliveries).toEqual(['x', 'x', 'linkedin']);
    expect(keys).toEqual(
      ['x', 'x', 'linkedin'].map((net) =>
        deliveryKey(tenantId, published.id, net as 'x' | 'linkedin')
      )
    );
  } finally {
    delete process.env.POSTIS_PUBLISH_URL;
    delete process.env.POSTIS_PUBLISH_TOKEN;
    jest.restoreAllMocks();
    cache.disconnect();
    try {
      const where = { tenant_id: tenantId };
      await db.$transaction([
        db.postisRevision.deleteMany({ where }),
        db.postisTenantQuotaLedger.deleteMany({ where }),
        db.postisCoreF01SocialSchedule.deleteMany({ where }),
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
