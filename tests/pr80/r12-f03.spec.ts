import 'reflect-metadata';
import { randomBytes, randomUUID } from 'node:crypto';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import {
  PostisAuthGuard,
  signPostisToken,
} from '@gitroom/nestjs-libraries/security/postis-auth-guard';
import { PostisRuntime } from '@gitroom/backend/api/routes/prod-batch1/postis-runtime';
import { R12F03ShortFormVideoGenService } from '@gitroom/nestjs-libraries/prod/batch1/r12_f03_short_form_video_gen.service';
import { R12F03ShortFormVideoGenController } from '@gitroom/backend/api/routes/prod-batch1/r12-f03.controller';

const db = new PrismaService();
const guard = new PostisAuthGuard(db);
const runtime = new PostisRuntime(db);
const service = new R12F03ShortFormVideoGenService(db);
const controller = new R12F03ShortFormVideoGenController(
  guard,
  runtime,
  service
);
const actorId = randomUUID();
const input = {
  ...{
    title: 'Trailer',
    aspectRatio: '9:16' as const,
    scenes: [
      { caption: 'Intro', durationSec: 5 },
      { caption: 'Closing', durationSec: 10 },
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
it('rejects VIDEO_LIMIT before writing any records', async () => {
  await expect(
    service.createVideoJob('t', actorId, {
      ...input,
      scenes: Array.from({ length: 11 }, () => ({
        caption: 'test',
        durationSec: 60,
      })),
    })
  ).rejects.toMatchObject({ code: 'VIDEO_LIMIT' });
});
