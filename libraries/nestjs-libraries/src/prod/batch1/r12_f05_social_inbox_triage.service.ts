import { randomUUID } from 'crypto';
import { Injectable } from '@nestjs/common';
import { performance } from 'perf_hooks';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import {
  assertAcyclicDag,
  Batch1PrismaClientLike,
  formatSseEvent,
  PostisPrismaEntityRepository,
  ProdDomainError,
  ProdEntityRecord,
  TenantCircuitBreaker,
  TenantRateLimiter,
  verifyAuditHmac,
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
  previousAuditChecksum: string;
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
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    this.db = prisma as unknown as Batch1PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<SocialInboxTriagePayload>(
      'R12-F05',
      'com.meridian.r12.unified_social_inbox_comment_triage.v1',
      () => this.db.postisCoreF05SocialInboxTriage,
      () => this.db.postisTenantQuotaLedger
    );
  }

  public setTenantDegraded(tenantId: string, degraded: boolean): void {
    if (degraded) {
      this.degradedTenants.add(tenantId);
    } else {
      this.degradedTenants.delete(tenantId);
    }
  }

  public isTenantDegraded(tenantId: string): boolean {
    return (
      this.degradedTenants.has(tenantId) || this.circuitBreaker.isOpen(tenantId)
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
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const started = performance.now();

    const ruleIds = (input.triageRules ?? [{ ruleId: 'default-triage' }]).map(
      (r) => r.ruleId
    );
    const ruleOrder = assertAcyclicDag(ruleIds, input.ruleEdges ?? []);

    const degraded = this.isTenantDegraded(tenantId);
    const priority = classifyUrgency(input.messages);

    const priorClusters = await this.repo.listByTenant(tenantId);
    const previousAuditChecksum =
      priorClusters.length > 0 ? priorClusters[0].auditChecksum : 'GENESIS';

    const measuredLatencyMs = Math.max(
      1,
      Math.round(performance.now() - started)
    );
    const messageIds = input.messages.map((m) => m.messageId.trim());

    const result = await this.repo.createIdempotent({
      tenantId,
      idempotencyKey: input.idempotencyKey.trim(),
      status: degraded ? 'DEGRADED_OPEN' : 'OPEN',
      payload: {
        clusterTitle: input.clusterTitle.trim(),
        priority,
        ruleOrder,
        messageIds,
        previousAuditChecksum,
        createdByActorId: actorId,
      },
      degradedFallback: degraded,
      latencyMs: measuredLatencyMs,
      quotaCost: messageIds.length,
      previousChecksum: previousAuditChecksum,
    });

    if (!result.deduplicated) {
      for (const msg of input.messages) {
        await this.db.postisCoreF05InboxMessage.create({
          data: {
            id: randomUUID(),
            tenant_id: tenantId,
            cluster_id: result.record.id,
            message_id: msg.messageId.trim(),
            channel: msg.channel.trim(),
            author_handle: msg.authorHandle.trim(),
            body: msg.body.trim(),
            priority,
          },
        });
      }
    }

    return result;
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

  public async streamProgress(tenantId: string, id: string): Promise<string> {
    const rec = await this.getTriageCluster(tenantId, id);
    return (
      formatSseEvent('progress', {
        featureId: 'R12-F05',
        entityId: rec.id,
        priority: rec.payload.priority,
        messageCount: rec.payload.messageIds.length,
      }) +
      formatSseEvent('done', { entityId: rec.id, checksum: rec.auditChecksum })
    );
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
        previousAuditChecksum: existing.auditChecksum,
      },
      degradedFallback: this.isTenantDegraded(tenantId),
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
    const res = await this.repo.deleteEntity(tenantId, id);
    const deletedMsgs = await this.db.postisCoreF05InboxMessage.deleteMany({
      where: { tenant_id: tenantId, cluster_id: id },
    });
    return {
      deleted: res.deleted,
      cascadedMessagesDeleted: deletedMsgs.count,
      quotaConsumed: res.quotaConsumed,
    };
  }

  public getQuotaConsumed(tenantId: string): Promise<number> {
    return this.repo.getQuotaConsumed(tenantId);
  }

  public verifyAuditChainLink(
    record: ProdEntityRecord<SocialInboxTriagePayload>
  ): boolean {
    return verifyAuditHmac(
      record.auditChecksum,
      'R12-F05',
      record.tenantId,
      record.id,
      record.version,
      record.status,
      record.payload,
      record.payload.previousAuditChecksum
    );
  }
}
