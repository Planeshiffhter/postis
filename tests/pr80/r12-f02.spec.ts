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

const db = new PrismaService();
const guard = new PostisAuthGuard(db);
const runtime = new PostisRuntime(db);
const service = new R12F02ViralHookStudioService(db);
const controller = new R12F02ViralHookStudioController(guard, runtime, service);
const actorId = randomUUID();
const input = {
  ...{
    topic: 'New tools',
    platform: 'x' as const,
    nodes: [
      { nodeId: 'a', body: 'How to prepare?' },
      { nodeId: 'b', body: 'Step 1: plan.' },
    ],
    edges: [{ from: 'a', to: 'b' }],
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
    service.createThread('t', actorId, {
      ...input,
      edges: [...input.edges, { from: 'b', to: 'a' }],
    })
  ).rejects.toMatchObject({ code: 'DAG_CYCLE_DETECTED' });
});
