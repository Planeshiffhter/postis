import { createHmac } from 'node:crypto';
import { sha256Hex } from '@gitroom/nestjs-libraries/security/postis-auth-guard';
import { canonicalJson } from '@gitroom/nestjs-libraries/prod/batch1/batch1.repository';
import 'reflect-metadata';
import { randomBytes, randomUUID } from 'node:crypto';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import {
  PostisAuthGuard,
  signPostisToken,
} from '@gitroom/nestjs-libraries/security/postis-auth-guard';
import { PostisRuntime } from '@gitroom/backend/api/routes/prod-batch1/postis-runtime';
import { R12F05SocialInboxTriageService } from '@gitroom/nestjs-libraries/prod/batch1/r12_f05_social_inbox_triage.service';
import { R12F05SocialInboxTriageController } from '@gitroom/backend/api/routes/prod-batch1/r12-f05.controller';

import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ActivityGuard } from '@gitroom/backend/api/routes/prod-batch1/postis-activity.controller';
import { TenantResilience } from '@gitroom/nestjs-libraries/prod/batch1/batch1.repository';
import { Redis } from 'ioredis';
@Module({
  controllers: [R12F05SocialInboxTriageController],
  providers: [
    PrismaService,
    PostisRuntime,
    ActivityGuard,
    R12F05SocialInboxTriageService,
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
    POSTIS_ENABLED_FEATURES: 'R12-F05',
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
    const base = (await app.getUrl()) + '/api/v2/postis/social-inbox-triage';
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
      clusterTitle: 'Support',
      messages: [
        {
          messageId: 'm1',
          channel: 'x',
          authorHandle: 'user',
          body: 'Service outage',
        },
      ],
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
    expect(row.payload.priority).toBe('P0_CRISIS');
    expect(
      await db.postisCoreF05InboxMessage.count({
        where: { tenant_id: tenantId, cluster_id: row.id },
      })
    ).toBe(1);
    const conflict = await send('', 'POST', input, admin, randomUUID());
    expect(conflict.status).toBe(409);
    expect(
      await db.postisCoreF05SocialInboxTriage.count({
        where: { tenant_id: tenantId },
      })
    ).toBe(1);
    const url = '/' + row.id;
    expect((await send(url, 'GET', null, token(other, 'admin'))).status).toBe(
      404
    );
    delete process.env.POSTIS_INBOX_REPLY_URL;
    expect(
      (
        await send(url + '/replies', 'POST', {
          messageId: 'm1',
          text: 'We are investigating.',
        })
      ).status
    ).toBe(503);
    expect(
      (
        await send(url + '/replies', 'POST', {
          messageId: 'foreign',
          text: 'No',
        })
      ).status
    ).toBe(404);
    const transport = global.fetch;
    const delivered: string[] = [];
    const replyUrl = 'https://reply.example.invalid';
    process.env.POSTIS_INBOX_REPLY_URL = replyUrl;
    process.env.POSTIS_INBOX_REPLY_TOKEN = randomUUID();
    jest.spyOn(global, 'fetch').mockImplementation(async (target, options) => {
      if (String(target) !== replyUrl) return transport(target, options);
      const payload = JSON.parse(String(options.body));
      expect(payload).toMatchObject({
        tenantId,
        actorId,
        channel: 'x',
        messageId: 'm1',
        text: 'Confirmed',
      });
      delivered.push(
        (options.headers as Record<string, string>)['Idempotency-Key']
      );
      return Response.json({ replyId: 'accepted' });
    });
    const reply = { messageId: 'm1', text: 'Confirmed' };
    expect(
      (await send(url + '/replies', 'POST', reply, token(other, 'admin')))
        .status
    ).toBe(404);
    for (const attempt of [1, 2]) {
      const result = await send(url + '/replies', 'POST', reply);
      expect((await result.json()).data.replyId).toBe('accepted');
    }
    expect(delivered).toHaveLength(2);
    expect(delivered[0]).toMatch(/^[a-f0-9]{64}$/);
    expect(delivered[1]).toBe(delivered[0]);
    const change = { ...{ status: 'RESOLVED' }, expectedVersion: 1 };
    expect((await send(url, 'PATCH', change)).status).toBe(200);
    expect((await send(url, 'PATCH', change)).status).toBe(409);
    const current = await send(url, 'GET');
    expect(current.status).toBe(200);
    const updated = (await current.json()).data;
    expect(updated.version).toBe(2);
    const where = { tenant_id: tenantId, id: row.id };
    await db.postisCoreF05SocialInboxTriage.updateMany({
      where,
      data: { audit_checksum: 'corrupt' },
    });
    expect((await send(url, 'GET')).status).toBe(409);
    await db.postisCoreF05SocialInboxTriage.updateMany({
      where,
      data: { audit_checksum: updated.auditChecksum },
    });
    expect((await send(url, 'DELETE')).status).toBe(200);
    expect(
      await db.postisCoreF05InboxMessage.count({
        where: { tenant_id: tenantId },
      })
    ).toBe(0);
    expect((await send()).status).toBe(409);
    expect((await send(url, 'GET')).status).toBe(404);
    const apiKey = randomBytes(32).toString('hex');
    const secret = randomBytes(32).toString('hex');
    process.env.POSTIS_INBOX_WEBHOOK_SECRET = secret;
    await db.organization.update({
      where: { id: tenantId },
      data: { postisApiKeyHash: sha256Hex(apiKey) },
    });
    const event = {
      ...input,
      idempotencyKey: randomUUID(),
      messages: [{ ...input.messages[0], messageId: 'hook-2' }],
    };
    const ingest = (tenant: string, seconds: number) => {
      const timestamp = String(seconds);
      const signature = createHmac('sha256', secret)
        .update(canonicalJson([tenant, timestamp, event]))
        .digest('hex');
      return fetch(base + '/webhook', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'x-postis-signature': signature,
          'x-postis-timestamp': timestamp,
        },
        body: JSON.stringify(event),
      });
    };
    const now = Math.floor(Date.now() / 1000);
    expect((await ingest(other, now)).status).toBe(403);
    expect((await ingest(tenantId, now - 601)).status).toBe(403);
    expect((await ingest(tenantId, now)).status).toBe(201);
    const duplicate = await ingest(tenantId, now);
    expect((await duplicate.json()).data.deduplicated).toBe(true);
    expect(
      await db.postisCoreF05InboxMessage.count({
        where: { tenant_id: tenantId, message_id: 'hook-2' },
      })
    ).toBe(1);
  } finally {
    delete process.env.POSTIS_INBOX_WEBHOOK_SECRET;
    delete process.env.POSTIS_INBOX_REPLY_URL;
    delete process.env.POSTIS_INBOX_REPLY_TOKEN;
    jest.restoreAllMocks();
    cache.disconnect();
    try {
      const where = { tenant_id: tenantId };
      await db.$transaction([
        db.postisRevision.deleteMany({ where }),
        db.postisTenantQuotaLedger.deleteMany({ where }),
        db.postisCoreF05SocialInboxTriage.deleteMany({ where }),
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
