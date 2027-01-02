import { createHmac, timingSafeEqual } from 'node:crypto';
import { canonicalJson } from './batch1.repository';
import { createHash } from 'node:crypto';
import { randomUUID } from 'crypto';
import { Injectable } from '@nestjs/common';
import { performance } from 'perf_hooks';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import {
  assertAcyclicDag,
  Batch1PrismaClientLike,
  PostisPrismaEntityRepository,
  ProdDomainError,
  ProdEntityRecord,
} from './batch1.repository';

export type TriagePriority = 'P0_CRISIS' | 'P1_HIGH' | 'P2_NORMAL' | 'P3_LOW';

export interface InboxMessageRecord {
  messageId: string;
  clusterId: string;
  tenantId: string;
  channel: string;
  authorHandle: string;
  body: string;
  priority: TriagePriority;
}

export interface SocialInboxTriagePayload {
  clusterTitle: string;
  priority: TriagePriority;
  ruleOrder: string[];
  messageIds: string[];
  createdByActorId: string;
}

export interface CreateInboxTriageClusterInput {
  idempotencyKey: string;
  clusterTitle: string;
  messages: Array<{
    messageId: string;
    channel: string;
    authorHandle: string;
    body: string;
  }>;
  triageRules?: Array<{ ruleId: string }>;
  ruleEdges?: Array<{ from: string; to: string }>;
}

export interface UpdateInboxTriageClusterInput {
  expectedVersion: number;
  status?: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';
  priority?: TriagePriority;
}

function classifyUrgency(messages: Array<{ body: string }>): TriagePriority {
  const joined = messages.map((m) => m.body).join(' ');
  if (/\b(outage|hacked|breach|lawsuit|fraud|down)\b/i.test(joined)) {
    return 'P0_CRISIS';
  }
  if (/\b(refund|broken|billing|urgent|cancel|cannot login)\b/i.test(joined)) {
    return 'P1_HIGH';
  }
  if (/\b(question|pricing|feature|demo|support)\b/i.test(joined)) {
    return 'P2_NORMAL';
  }
  return 'P3_LOW';
}

@Injectable()
export class R12F05SocialInboxTriageService {
  private readonly db: Batch1PrismaClientLike;
  private readonly repo: PostisPrismaEntityRepository<SocialInboxTriagePayload>;
  constructor(prisma: PrismaService) {
    this.db = prisma as unknown as Batch1PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<SocialInboxTriagePayload>(
      'R12-F05',
      'com.meridian.r12.unified_social_inbox_comment_triage.v1',
      () => this.db.postisCoreF05SocialInboxTriage,
      () => this.db.postisTenantQuotaLedger
    );
  }

  public async createTriageCluster(
    tenantId: string,
    actorId: string,
    input: CreateInboxTriageClusterInput
  ): Promise<{
    record: ProdEntityRecord<SocialInboxTriagePayload>;
    deduplicated: boolean;
  }> {
    const started = performance.now();

    const ruleIds = (input.triageRules ?? [{ ruleId: 'default-triage' }]).map(
      (r) => r.ruleId
    );
    const ruleOrder = assertAcyclicDag(ruleIds, input.ruleEdges ?? []);

    const priority = classifyUrgency(input.messages);

    const measuredLatencyMs = Math.max(
      1,
      Math.round(performance.now() - started)
    );
    const messageIds = input.messages.map((m) => m.messageId.trim());

    if (new Set(messageIds).size !== messageIds.length)
      throw new ProdDomainError(
        400,
        'DUPLICATE_MESSAGE',
        'Message identifiers must be unique'
      );
    const result = await this.repo
      .createIdempotent({
        tenantId,
        idempotencyKey: createHash('sha256')
          .update(JSON.stringify([actorId, input.idempotencyKey.trim()]))
          .digest('hex'),
        status: 'OPEN',
        payload: {
          clusterTitle: input.clusterTitle.trim(),
          priority,
          ruleOrder,
          messageIds,
          createdByActorId: actorId,
        },
        degradedFallback: false,
        latencyMs: measuredLatencyMs,
        quotaCost: messageIds.length,
        createChildren: async (tx, id) => {
          for (const msg of input.messages) {
            await tx.postisCoreF05InboxMessage.create({
              data: {
                id: randomUUID(),
                tenant_id: tenantId,
                cluster_id: id,
                message_id: msg.messageId.trim(),
                channel: msg.channel.trim(),
                author_handle: msg.authorHandle.trim(),
                body: msg.body.trim(),
                priority,
              },
            });
          }
        },
      })
      .catch((error: unknown) => {
        if (
          error &&
          typeof error === 'object' &&
          'code' in error &&
          error.code === 'P2002'
        )
          throw new ProdDomainError(
            409,
            'MESSAGE_EXISTS',
            'Message already assigned'
          );
        throw error;
      });
    return result;
  }

  public async ingest(
    tenantId: string,
    actorId: string,
    input: CreateInboxTriageClusterInput,
    timestamp: string,
    signature: string
  ) {
    const secret = process.env.POSTIS_INBOX_WEBHOOK_SECRET;
    if (!secret || secret.length < 32)
      throw new ProdDomainError(
        503,
        'HOOK_UNAVAILABLE',
        'Webhook verification unavailable'
      );
    const expected = createHmac('sha256', secret)
      .update(canonicalJson([tenantId, timestamp, input]))
      .digest();
    if (
      !/^\d{10}$/.test(timestamp) ||
      Math.abs(Date.now() / 1000 - Number(timestamp)) > 300 ||
      !/^[a-f0-9]{64}$/.test(signature) ||
      !timingSafeEqual(expected, Buffer.from(signature, 'hex'))
    )
      throw new ProdDomainError(
        403,
        'INVALID_SIGNATURE',
        'Invalid or expired webhook'
      );
    return this.createTriageCluster(tenantId, actorId, input);
  }
  public async reply(
    tenantId: string,
    actorId: string,
    id: string,
    messageId: string,
    text: string,
    key: string
  ) {
    const record = await this.getTriageCluster(tenantId, id);
    if (!record.payload.messageIds.includes(messageId))
      throw new ProdDomainError(404, 'MESSAGE_NOT_FOUND', 'Message not found');
    const [message] = await this.db.postisCoreF05InboxMessage.findMany({
      where: {
        tenant_id: tenantId,
        cluster_id: id,
        message_id: messageId,
        deleted_at: null,
      },
    });
    if (!message)
      throw new ProdDomainError(404, 'MESSAGE_NOT_FOUND', 'Message not found');
    const endpoint = process.env.POSTIS_INBOX_REPLY_URL,
      token = process.env.POSTIS_INBOX_REPLY_TOKEN;
    const requestId = createHash('sha256')
      .update(canonicalJson([tenantId, id, messageId, actorId, key]))
      .digest('hex');
    try {
      if (!endpoint?.startsWith('https://') || !token) throw new Error();
      const result = await fetch(endpoint, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + token,
          'Idempotency-Key': requestId,
        },
        body: JSON.stringify({
          tenantId,
          actorId,
          channel: message.channel,
          messageId,
          text,
        }),
      });
      if (!result.ok) throw new Error();
      const data = await result.json();
      if (typeof data?.replyId !== 'string' || !data.replyId.trim())
        throw new Error();
      return { replyId: data.replyId as string };
    } catch {
      throw new ProdDomainError(
        503,
        'REPLY_UNCONFIRMED',
        'Reply not confirmed. Retry with the same key.'
      );
    }
  }
  public listTriageClusters(
    tenantId: string
  ): Promise<ProdEntityRecord<SocialInboxTriagePayload>[]> {
    return this.repo.listByTenant(tenantId);
  }

  public async listActiveMessages(
    tenantId: string
  ): Promise<InboxMessageRecord[]> {
    const rows = await this.db.postisCoreF05InboxMessage.findMany({
      where: { tenant_id: tenantId, deleted_at: null },
    });
    return rows.map((r) => ({
      messageId: r.message_id,
      clusterId: r.cluster_id,
      tenantId: r.tenant_id,
      channel: r.channel,
      authorHandle: r.author_handle,
      body: r.body,
      priority: r.priority as TriagePriority,
    }));
  }

  public async getTriageCluster(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<SocialInboxTriagePayload>> {
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'TRIAGE_CLUSTER_NOT_FOUND',
        `Triage cluster "${id}" not found`
      );
    }
    return rec;
  }

  public async updateTriageCluster(
    tenantId: string,
    id: string,
    input: UpdateInboxTriageClusterInput
  ): Promise<ProdEntityRecord<SocialInboxTriagePayload>> {
    const started = performance.now();
    const existing = await this.getTriageCluster(tenantId, id);
    const measuredLatencyMs = Math.max(
      1,
      Math.round(performance.now() - started)
    );

    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status ?? existing.status,
      payload: {
        ...existing.payload,
        priority: input.priority ?? existing.payload.priority,
      },
      degradedFallback: false,
      latencyMs: measuredLatencyMs,
    });
  }

  /**
   * Cascading Prisma delete: tombstones cluster AND deletes all member rows in
   * postis_core_f05_inbox_messages so recomputing never resurrects them.
   */
  public async deleteClusterAndMessages(
    tenantId: string,
    id: string
  ): Promise<{
    deleted: boolean;
    cascadedMessagesDeleted: number;
    quotaConsumed: number;
  }> {
    await this.getTriageCluster(tenantId, id);
    let cascadedMessagesDeleted = 0;
    const result = await this.repo.deleteEntity(tenantId, id, async (tx) => {
      cascadedMessagesDeleted = (
        await tx.postisCoreF05InboxMessage.deleteMany({
          where: { tenant_id: tenantId, cluster_id: id },
        })
      ).count;
    });
    return { ...result, cascadedMessagesDeleted };
  }

  public getQuotaConsumed(tenantId: string): Promise<number> {
    return this.repo.getQuotaConsumed(tenantId);
  }
}
