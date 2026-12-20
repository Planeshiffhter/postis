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

export interface ThreadPostNode {
  nodeId: string;
  body: string;
  hookScore: number;
}

export interface ViralHookThreadPayload {
  topic: string;
  platform: 'x' | 'linkedin' | 'threads' | 'bluesky';
  nodes: ThreadPostNode[];
  topologicalOrder: string[];
  averageHookScore: number;
  generationMode: 'R38_LIVE' | 'LOCAL_HEURISTIC_FALLBACK';
  createdByActorId: string;
}

export interface CreateViralHookThreadInput {
  idempotencyKey: string;
  topic: string;
  platform: 'x' | 'linkedin' | 'threads' | 'bluesky';
  nodes: Array<{ nodeId: string; body: string }>;
  edges?: Array<{ from: string; to: string }>;
}

export interface UpdateViralHookThreadInput {
  expectedVersion: number;
  topic?: string;
  status?: 'DRAFT' | 'APPROVED' | 'PUBLISHED';
}

function scoreHookDeterministic(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) {
    return 0;
  }
  let score = 45;
  if (trimmed.length >= 40 && trimmed.length <= 240) {
    score += 20;
  }
  if (/\d+/.test(trimmed)) {
    score += 12;
  }
  if (/[?!]/.test(trimmed)) {
    score += 10;
  }
  if (
    /\b(how|why|stop|secret|framework|mistake|proven|step)\b/i.test(trimmed)
  ) {
    score += 13;
  }
  return Math.min(100, score);
}

@Injectable()
export class R12F02ViralHookStudioService {
  private readonly repo: PostisPrismaEntityRepository<ViralHookThreadPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch1PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<ViralHookThreadPayload>(
      'R12-F02',
      'com.meridian.r12.ai_viral_hook_thread_studio.v1',
      () => db.postisCoreF02ViralHookThread,
      () => db.postisTenantQuotaLedger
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

  public async createThread(
    tenantId: string,
    actorId: string,
    input: CreateViralHookThreadInput
  ): Promise<{
    record: ProdEntityRecord<ViralHookThreadPayload>;
    deduplicated: boolean;
  }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const started = performance.now();

    const nodeIds = input.nodes.map((n) => n.nodeId);
    const topologicalOrder = assertAcyclicDag(nodeIds, input.edges ?? []);

    const degraded = this.isTenantDegraded(tenantId);
    const scoredNodes: ThreadPostNode[] = input.nodes.map((n) => ({
      nodeId: n.nodeId,
      body: n.body.trim(),
      hookScore: scoreHookDeterministic(n.body),
    }));

    const averageHookScore = Math.round(
      scoredNodes.reduce((sum, n) => sum + n.hookScore, 0) / scoredNodes.length
    );

    const measuredLatencyMs = Math.max(
      1,
      Math.round(performance.now() - started)
    );

    return this.repo.createIdempotent({
      tenantId,
      idempotencyKey: input.idempotencyKey.trim(),
      status: 'DRAFT',
      payload: {
        topic: input.topic.trim(),
        platform: input.platform,
        nodes: scoredNodes,
        topologicalOrder,
        averageHookScore,
        generationMode: degraded ? 'LOCAL_HEURISTIC_FALLBACK' : 'R38_LIVE',
        createdByActorId: actorId,
      },
      degradedFallback: degraded,
      latencyMs: measuredLatencyMs,
      quotaCost: scoredNodes.length,
    });
  }

  public listThreads(
    tenantId: string
  ): Promise<ProdEntityRecord<ViralHookThreadPayload>[]> {
    return this.repo.listByTenant(tenantId);
  }

  public async getThread(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<ViralHookThreadPayload>> {
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'THREAD_NOT_FOUND',
        `Thread "${id}" not found`
      );
    }
    return rec;
  }

  public async streamProgress(tenantId: string, id: string): Promise<string> {
    const rec = await this.getThread(tenantId, id);
    return (
      formatSseEvent('progress', {
        featureId: 'R12-F02',
        entityId: rec.id,
        status: rec.status,
        averageHookScore: rec.payload.averageHookScore,
        generationMode: rec.payload.generationMode,
      }) +
      formatSseEvent('done', { entityId: rec.id, checksum: rec.auditChecksum })
    );
  }

  public async updateThread(
    tenantId: string,
    id: string,
    input: UpdateViralHookThreadInput
  ): Promise<ProdEntityRecord<ViralHookThreadPayload>> {
    const started = performance.now();
    const existing = await this.getThread(tenantId, id);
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
        topic: input.topic?.trim() || existing.payload.topic,
      },
      degradedFallback: this.isTenantDegraded(tenantId),
      latencyMs: measuredLatencyMs,
    });
  }

  public deleteThread(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    return this.repo.deleteEntity(tenantId, id);
  }

  public getQuotaConsumed(tenantId: string): Promise<number> {
    return this.repo.getQuotaConsumed(tenantId);
  }

  public verifyChecksum(
    record: ProdEntityRecord<ViralHookThreadPayload>,
    previousChecksum = 'GENESIS'
  ): boolean {
    return verifyAuditHmac(
      record.auditChecksum,
      'R12-F02',
      record.tenantId,
      record.id,
      record.version,
      record.status,
      record.payload,
      previousChecksum
    );
  }
}
