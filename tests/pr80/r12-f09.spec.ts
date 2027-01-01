import 'reflect-metadata';
import { randomBytes, randomUUID } from 'node:crypto';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import {
  PostisAuthGuard,
  signPostisToken,
} from '@gitroom/nestjs-libraries/security/postis-auth-guard';
import { PostisRuntime } from '@gitroom/backend/api/routes/prod-batch1/postis-runtime';
import { R12F09RebacTenantIsolationService } from '@gitroom/nestjs-libraries/prod/batch2/r12_f09_rebac_tenant_isolation.service';
import { R12F09RebacTenantIsolationController } from '@gitroom/backend/api/routes/prod-batch2/r12-f09.controller';

const db = new PrismaService();
const guard = new PostisAuthGuard(db);
const runtime = new PostisRuntime(db);
const service = new R12F09RebacTenantIsolationService(db);
const controller = new R12F09RebacTenantIsolationController(
  guard,
  runtime,
  service
);
const actorId = randomUUID();
const input = {
  ...{
    subject: actorId,
    objectType: 'document',
    objectId: '42',
    relation: 'read' as const,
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
it('rejects SUBJECT_DENIED before writing any records', async () => {
  await expect(
    service.evaluateRebac('t', actorId, ['admin'], {
      ...input,
      subject: 'another',
    })
  ).rejects.toMatchObject({ code: 'SUBJECT_DENIED' });
});
