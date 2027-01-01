import { createHash } from 'node:crypto';
import { Queue, Worker, Job, DelayedError } from 'bullmq';
import { Logger } from '@nestjs/common';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { PostisRuntime } from '@gitroom/backend/api/routes/prod-batch1/postis-runtime';
import type {
  PostisPrismaEntityRepository,
  ProdEntityRecord,
} from './batch1.repository';
import type {
  SocialSchedulePayload,
  SocialNetwork,
} from './r12_f01_social_scheduler.service';

interface Dispatch {
  tenant: string;
  id: string;
  version: number;
}
type Schedule = ProdEntityRecord<SocialSchedulePayload>;
const queueName = 'postis-social-delivery-v1';
export function deliveryKey(
  tenant: string,
  id: string,
  channel: SocialNetwork
) {
  return createHash('sha256')
    .update(JSON.stringify([tenant, id, channel]))
    .digest('hex');
}
async function publishChannel(row: Schedule, network: SocialNetwork) {
  const url = process.env.POSTIS_PUBLISH_URL,
    secret = process.env.POSTIS_PUBLISH_TOKEN;
  if (!url?.startsWith('https://') || !secret?.trim())
    throw new Error('Publish adapter is unavailable');
  const key = deliveryKey(row.tenantId, row.id, network);
  const response = await fetch(url, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    headers: {
      Authorization: 'Bearer ' + secret,
      'Idempotency-Key': key,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      tenantId: row.tenantId,
      actorId: row.payload.createdByActorId,
      scheduleId: row.id,
      network,
      content: row.payload.content,
    }),
  });
  if (!response.ok) throw new Error('Publish adapter rejected delivery');
  const receipt = await response.json();
  if (
    typeof receipt?.postId !== 'string' ||
    !receipt.postId.trim() ||
    receipt.postId.length > 512
  )
    throw new Error('Unconfirmed publication');
  return receipt.postId as string;
}

// Enqueue a reference from the revision outbox before marking the revision published.
export class SocialDelivery {
  private readonly queue: Queue<Dispatch>;
  private readonly worker: Worker<Dispatch>;
  private readonly log = new Logger(SocialDelivery.name);
  constructor(
    private db: PrismaService,
    private runtime: PostisRuntime,
    private repo: PostisPrismaEntityRepository<SocialSchedulePayload>
  ) {
    const connection = { url: process.env.REDIS_URL };
    if (!connection.url) throw new Error('Redis required');
    this.queue = new Queue<Dispatch>(queueName, { connection });
    this.worker = new Worker<Dispatch>(
      queueName,
      (job, token) => this.deliver(job, token),
      { connection, concurrency: 4 }
    );
    this.worker.on('error', () =>
      this.log.error('Delivery worker unavailable')
    );
    this.queue.on('error', () => this.log.error('Delivery queue unavailable'));
  }
  async close() {
    await this.worker.close();
    await this.queue.close();
  }
  async enqueue(tenant: string, id: string, version: number) {
    const row = await this.repo.getById(tenant, id);
    if (
      !row ||
      row.status !== 'SCHEDULED' ||
      row.version !== version ||
      !Array.isArray(row.payload?.channelPlans)
    )
      return;
    const plan = row.payload.channelPlans.find((p) => p.status !== 'PUBLISHED');
    if (!plan) return;
    await this.queue.add(
      'publish',
      { tenant, id, version },
      {
        jobId: createHash('sha256')
          .update(JSON.stringify([tenant, id, version]))
          .digest('hex'),
        delay: Math.max(0, Date.parse(plan.scheduledAtIso) - Date.now()),
        attempts: 5,
        backoff: { type: 'exponential', delay: 1000 },
        removeOnComplete: { age: 86400, count: 5000 },
        removeOnFail: { age: 604800, count: 5000 },
      }
    );
  }
  private async active(tenant: string, actor: string) {
    if (actor === 'api-key:' + tenant)
      return !!(await this.db.organization.findFirst({
        where: { id: tenant, deletedAt: null, postisApiKeyHash: { not: null } },
        select: { id: true },
      }));
    return !!(await this.db.userOrganization.findFirst({
      where: {
        organizationId: tenant,
        userId: actor,
        disabled: false,
        user: { activated: true, deletedAt: null },
        organization: { deletedAt: null },
      },
      select: { userId: true },
    }));
  }
  private async deliver(job: Job<Dispatch>, token?: string) {
    const { tenant, id, version } = job.data;
    const row = await this.repo.getById(tenant, id);
    if (
      !row ||
      row.status !== 'SCHEDULED' ||
      row.version !== version ||
      !Array.isArray(row.payload?.channelPlans)
    )
      return;
    const plan = row.payload.channelPlans.find((p) => p.status !== 'PUBLISHED');
    if (!plan) return;
    const defer = async (ms: number) => {
      await job.moveToDelayed(Date.now() + Math.max(1000, ms), token);
      throw new DelayedError();
    };
    const delay = Math.max(
      Date.parse(plan.scheduledAtIso) - Date.now(),
      await this.runtime.cooldown(tenant, plan.network),
      await this.runtime.freezeRemaining(tenant)
    );
    if (delay > 0) return defer(delay);
    const save = (status: string, payload: SocialSchedulePayload) =>
      this.repo.updateOptimistic({
        tenantId: tenant,
        id,
        expectedVersion: version,
        status,
        payload,
        degradedFallback: false,
        latencyMs: 0,
      });
    if (!(await this.active(tenant, row.payload.createdByActorId))) {
      await save('PAUSED', row.payload);
      return;
    }
    try {
      await this.runtime.admit(tenant);
    } catch {
      return defer(30000);
    }
    const check = await this.repo.getById(tenant, id);
    if (!check || check.version !== version || check.status !== 'SCHEDULED')
      return;
    const freeze = await this.runtime.freezeRemaining(tenant);
    if (freeze > 0) return defer(freeze);
    let postId: string;
    try {
      postId = await publishChannel(row, plan.network);
    } catch {
      if (job.attemptsMade + 1 >= (job.opts.attempts ?? 1))
        await save('FAILED', row.payload);
      throw new Error('Social publish attempt failed');
    }
    const plans = row.payload.channelPlans.map((p) =>
      p.network === plan.network
        ? { ...p, status: 'PUBLISHED' as const, postId }
        : p
    );
    await save(
      plans.every((p) => p.status === 'PUBLISHED') ? 'PUBLISHED' : 'SCHEDULED',
      { ...row.payload, channelPlans: plans }
    );
  }
}
