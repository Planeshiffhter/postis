import { createHash } from 'node:crypto';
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

export interface ThreadPostNode {
  nodeId: string;
  body: string;
  hookScore: number;
}

export interface ViralHookThreadPayload {
  topic: string;
  platform: 'x' | 'linkedin' | 'threads' | 'bluesky';
  nodes: ThreadPostNode[];
  edges?: Array<{ from: string; to: string }>;
  topologicalOrder: string[];
  averageHookScore: number;
  generationMode: 'R38_LIVE' | 'LOCAL_HEURISTIC_FALLBACK' | 'MANUAL_EDIT';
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
  nodes?: CreateViralHookThreadInput['nodes'];
  edges?: CreateViralHookThreadInput['edges'];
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
  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch1PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<ViralHookThreadPayload>(
      'R12-F02',
      'com.meridian.r12.ai_viral_hook_thread_studio.v1',
      () => db.postisCoreF02ViralHookThread,
      () => db.postisTenantQuotaLedger
    );
  }

  private async generate(
    tenantId: string,
    actorId: string,
    input: CreateViralHookThreadInput
  ) {
    const url = process.env.POSTIS_R38_URL,
      key = process.env.POSTIS_R38_TOKEN;
    if (!url?.startsWith('https://') || !key) return null;
    try {
      const r = await fetch(url, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(450),
        headers: {
          Authorization: 'Bearer ' + key,
          'Content-Type': 'application/json',
          'Idempotency-Key': createHash('sha256')
            .update(JSON.stringify([tenantId, actorId, input.idempotencyKey]))
            .digest('hex'),
        },
        body: JSON.stringify({
          tenantId,
          topic: input.topic,
          platform: input.platform,
          nodes: input.nodes,
          edges: input.edges,
        }),
      });
      if (!r.ok) return null;
      const data = await r.json();
      const nodes: unknown[] = data?.nodes;
      if (!Array.isArray(nodes) || nodes.length !== input.nodes.length)
        return null;
      return input.nodes.map(({ nodeId }, i) => {
        const row = nodes[i] as { nodeId: string; body: string };
        if (
          row?.nodeId !== nodeId ||
          typeof row.body !== 'string' ||
          !row.body.trim() ||
          row.body.length > 4000
        )
          throw new Error('Invalid generation');
        return { nodeId, body: row.body };
      });
    } catch {
      return null;
    }
  }
  public async createThread(
    tenantId: string,
    actorId: string,
    input: CreateViralHookThreadInput
  ): Promise<{
    record: ProdEntityRecord<ViralHookThreadPayload>;
    deduplicated: boolean;
  }> {
    const started = performance.now();

    const nodeIds = input.nodes.map((n) => n.nodeId);
    if (new Set(nodeIds).size !== nodeIds.length)
      throw new ProdDomainError(
        400,
        'DUPLICATE_NODE',
        'Node identifiers must be unique'
      );
    const topologicalOrder = assertAcyclicDag(nodeIds, input.edges ?? []);

    const generated = await this.generate(tenantId, actorId, input);
    const scoredNodes: ThreadPostNode[] = (generated ?? input.nodes).map(
      (n) => ({
        nodeId: n.nodeId,
        body: n.body.trim(),
        hookScore: scoreHookDeterministic(n.body),
      })
    );

    const averageHookScore = Math.round(
      scoredNodes.reduce((sum, n) => sum + n.hookScore, 0) / scoredNodes.length
    );

    const measuredLatencyMs = Math.max(
      1,
      Math.round(performance.now() - started)
    );

    return this.repo.createIdempotent({
      tenantId,
      idempotencyKey: createHash('sha256')
        .update(JSON.stringify([actorId, input.idempotencyKey.trim()]))
        .digest('hex'),
      status: 'DRAFT',
      payload: {
        topic: input.topic.trim(),
        platform: input.platform,
        nodes: scoredNodes,
        topologicalOrder,
        edges: input.edges ?? [],
        averageHookScore,
        generationMode: generated ? 'R38_LIVE' : 'LOCAL_HEURISTIC_FALLBACK',
        createdByActorId: actorId,
      },
      degradedFallback: !generated,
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

  public async updateThread(
    tenantId: string,
    id: string,
    input: UpdateViralHookThreadInput
  ): Promise<ProdEntityRecord<ViralHookThreadPayload>> {
    const started = performance.now();
    if (input.status === 'PUBLISHED')
      throw new ProdDomainError(
        403,
        'WORKER_ONLY',
        'Cannot mark a draft published'
      );
    const existing = await this.getThread(tenantId, id);
    const changed =
      input.nodes !== undefined ||
      input.edges !== undefined ||
      (input.topic !== undefined && input.topic !== existing.payload.topic);
    const nodes = input.nodes ?? existing.payload.nodes;
    const ids = nodes.map((n) => n.nodeId);
    if (new Set(ids).size !== ids.length)
      throw new ProdDomainError(
        400,
        'DUPLICATE_NODE',
        'Node identifiers must be unique'
      );
    const edges = input.edges ?? existing.payload.edges ?? [];
    const topologicalOrder = assertAcyclicDag(ids, edges);
    const scored = nodes.map((node) => ({
      ...node,
      hookScore: scoreHookDeterministic(node.body),
    }));
    const payload: ViralHookThreadPayload = changed
      ? {
          ...existing.payload,
          topic: input.topic ?? existing.payload.topic,
          edges,
          nodes: scored,
          topologicalOrder,
          averageHookScore: Math.round(
            scored.reduce((total, node) => total + node.hookScore, 0) /
              scored.length
          ),
          generationMode: 'MANUAL_EDIT',
        }
      : existing.payload;
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: changed ? 'DRAFT' : input.status ?? existing.status,
      payload,
      degradedFallback: changed ? false : existing.degradedFallback,
      latencyMs: Math.max(1, Math.round(performance.now() - started)),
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
}
