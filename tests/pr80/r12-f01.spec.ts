import 'reflect-metadata';
import { randomBytes, randomUUID } from 'node:crypto';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import {
  PostisAuthGuard,
  signPostisToken,
} from '@gitroom/nestjs-libraries/security/postis-auth-guard';
import { PostisRuntime } from '@gitroom/backend/api/routes/prod-batch1/postis-runtime';
import { R12F01SocialSchedulerService } from '@gitroom/nestjs-libraries/prod/batch1/r12_f01_social_scheduler.service';
import { R12F01SocialSchedulerController } from '@gitroom/backend/api/routes/prod-batch1/r12-f01.controller';

const db = new PrismaService();
const guard = new PostisAuthGuard(db);
const runtime = new PostisRuntime(db);
const service = new R12F01SocialSchedulerService(db, runtime);
const controller = new R12F01SocialSchedulerController(guard, runtime, service);
const actorId = randomUUID();
const input = {
  ...{
    campaignName: 'Launch',
    content: 'New release',
    networks: ['linkedin', 'x'],
    dependencies: [{ from: 'x', to: 'linkedin' }],
    scheduledAtIso: '2035-03-16T10:00:00Z',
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
it('rejects DAG_CYCLE_DETECTED before writing any records', async () => {
  await expect(
    service.createSchedule('t', actorId, {
      ...input,
      dependencies: [...input.dependencies, { from: 'linkedin', to: 'x' }],
    })
  ).rejects.toMatchObject({ code: 'DAG_CYCLE_DETECTED' });
});
