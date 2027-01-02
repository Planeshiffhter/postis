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

const db = new PrismaService();
const guard = new PostisAuthGuard(db);
const runtime = new PostisRuntime(db);
const service = new R12F05SocialInboxTriageService(db);
const controller = new R12F05SocialInboxTriageController(
  guard,
  runtime,
  service
);
const actorId = randomUUID();
const input = {
  ...{
    clusterTitle: 'Support',
    messages: [
      {
        messageId: 'm1',
        channel: 'x',
        authorHandle: 'user',
        body: 'Service outage',
      },
    ],
  },
  idempotencyKey: randomUUID(),
};
afterAll(async () => {
  await db.$disconnect();
});
it('rejects anonymous creation before validation or persistence', async () => {
  await expect(controller.create({ headers: {} }, input)).rejects.toMatchObject(
    { status: 401 }
  );
});
it('refuses forged tenant and role headers', async () => {
  await expect(
    controller.list({
      headers: { 'x-tenant-id': 'fake', 'x-actor-roles': 'owner' },
    })
  ).rejects.toMatchObject({ status: 401 });
});
it('rejects DUPLICATE_MESSAGE before writing any records', async () => {
  await expect(
    service.createTriageCluster('t', actorId, {
      ...input,
      messages: [...input.messages, ...input.messages],
    })
  ).rejects.toMatchObject({ code: 'DUPLICATE_MESSAGE' });
});

it('rejects a forged webhook before creating a conversation', async () => {
  const old = process.env.POSTIS_INBOX_WEBHOOK_SECRET;
  process.env.POSTIS_INBOX_WEBHOOK_SECRET = randomBytes(32).toString('hex');
  try {
    await expect(
      service.ingest(
        't',
        actorId,
        input,
        String(Math.floor(Date.now() / 1000)),
        '0'.repeat(64)
      )
    ).rejects.toMatchObject({ code: 'INVALID_SIGNATURE' });
  } finally {
    if (old === undefined) delete process.env.POSTIS_INBOX_WEBHOOK_SECRET;
    else process.env.POSTIS_INBOX_WEBHOOK_SECRET = old;
  }
});
