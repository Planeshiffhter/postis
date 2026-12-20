import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { performance } from 'perf_hooks';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import {
  formatSseEvent,
  PostisPrismaEntityRepository,
  ProdDomainError,
  ProdEntityRecord,
  TenantCircuitBreaker,
  TenantRateLimiter,
  verifyAuditHmac,
} from '../batch1/batch1.repository';
import { Batch6PrismaClientLike } from './r12_f26_email_edge.service';

export interface GraphEdgeInput {
  from: string;
  to: string;
  relation: string;
}

export interface LightRagGraphPayload {
  contractVersion: 'contracts.rag.graph.http.v1';
  ownerId: 'OWN-08';
  corpusNamespace: string;
  entities: string[];
  edges: GraphEdgeInput[];
  hopDepth: number;
  acyclicVerified: boolean;
  graphSnapshotSha256: string;
  queryLatencyMs: number;
  within2HopSla: boolean;
  createdByActorId: string;
}

export interface CreateLightRagGraphInput {
  idempotencyKey: string;
  corpusNamespace: string;
  entities: string[];
  edges: GraphEdgeInput[];
  hopDepth: number;
  enforceAcyclic?: boolean;
}

export interface UpdateLightRagGraphInput {
  expectedVersion: number;
  status: 'INDEXED' | 'LEXICAL_FALLBACK' | 'COMPACTED';
  hopDepth?: number;
}

/**
 * Kahn's algorithm cycle detector for LightRAG entity dependency graphs.
 */
export function hasGraphCycle(
  entities: string[],
  edges: GraphEdgeInput[]
): boolean {
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const node of entities) {
    inDegree.set(node, 0);
    adj.set(node, []);
  }
  for (const edge of edges) {
    if (!inDegree.has(edge.from)) {
      inDegree.set(edge.from, 0);
      adj.set(edge.from, []);
    }
    if (!inDegree.has(edge.to)) {
      inDegree.set(edge.to, 0);
      adj.set(edge.to, []);
    }
    adj.get(edge.from)!.push(edge.to);
    inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1);
  }

  const queue: string[] = [];
  for (const [node, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(node);
  }

  let visited = 0;
  while (queue.length > 0) {
    const curr = queue.shift()!;
    visited += 1;
    for (const nxt of adj.get(curr) ?? []) {
      const nextDeg = (inDegree.get(nxt) ?? 1) - 1;
      inDegree.set(nxt, nextDeg);
      if (nextDeg === 0) queue.push(nxt);
    }
  }
  return visited < inDegree.size;
}

@Injectable()
export class R12F28LightRagGraphService {
  private readonly repo: PostisPrismaEntityRepository<LightRagGraphPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch6PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<LightRagGraphPayload>(
      'R12-F28',
      'com.meridian.r12.r42_lightrag_multi_hop_context_enrichment.v1',
      () => db.postisGraphSyncEntitiesF28,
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

  public async createGraphSync(
    tenantId: string,
    actorId: string,
    input: CreateLightRagGraphInput
  ): Promise<ProdEntityRecord<LightRagGraphPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    if (this.circuitBreaker.isOpen(tenantId)) {
      throw new ProdDomainError(
        503,
        'CIRCUIT_BREAKER_OPEN',
        'Circuit breaker is open for tenant'
      );
    }

    if (input.hopDepth < 1 || input.hopDepth > 3) {
      throw new ProdDomainError(
        400,
        'LIGHTRAG_HOP_DEPTH_INVALID',
        'Multi-hop traversal depth must be between 1 and 3'
      );
    }

    const cyclic = hasGraphCycle(input.entities, input.edges);
    if (input.enforceAcyclic !== false && cyclic) {
      throw new ProdDomainError(
        400,
        'LIGHTRAG_GRAPH_CYCLE_DETECTED',
        'Entity dependency graph contains a cycle under Kahn DAG validation'
      );
    }

    const degraded = this.degradedTenants.has(tenantId);
    const queryLatencyMs = Math.max(1, Math.round(performance.now() - start));
    const graphSnapshotSha256 = createHash('sha256')
      .update(
        `${tenantId}|${input.corpusNamespace}|${JSON.stringify(
          input.entities
        )}|${JSON.stringify(input.edges)}`
      )
      .digest('hex');

    const payload: LightRagGraphPayload = {
      contractVersion: 'contracts.rag.graph.http.v1',
      ownerId: 'OWN-08',
      corpusNamespace: input.corpusNamespace,
      entities: input.entities,
      edges: input.edges,
      hopDepth: input.hopDepth,
      acyclicVerified: !cyclic,
      graphSnapshotSha256,
      queryLatencyMs,
      within2HopSla: queryLatencyMs < 200,
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: degraded ? 'LEXICAL_FALLBACK' : 'INDEXED',
        payload,
        degradedFallback: degraded,
        latencyMs: queryLatencyMs,
      });
      return res.record;
    } catch (err) {
      this.circuitBreaker.recordFailure(tenantId);
      throw err;
    }
  }

  public async listGraphSyncs(
    tenantId: string
  ): Promise<ProdEntityRecord<LightRagGraphPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getGraphSync(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<LightRagGraphPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'LIGHTRAG_GRAPH_NOT_FOUND',
        `Record "${id}" not found`
      );
    }
    if (
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F28',
        rec.tenantId,
        rec.id,
        rec.version,
        rec.status,
        rec.payload,
        'GENESIS'
      )
    ) {
      throw new ProdDomainError(
        409,
        'AUDIT_HMAC_MISMATCH',
        'Audit HMAC verification failed'
      );
    }
    return rec;
  }

  public async updateGraphSync(
    tenantId: string,
    id: string,
    input: UpdateLightRagGraphInput
  ): Promise<ProdEntityRecord<LightRagGraphPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.repo.getById(tenantId, id);
    if (!existing) {
      throw new ProdDomainError(
        404,
        'LIGHTRAG_GRAPH_NOT_FOUND',
        `Record "${id}" not found`
      );
    }
    if (
      input.hopDepth !== undefined &&
      (input.hopDepth < 1 || input.hopDepth > 3)
    ) {
      throw new ProdDomainError(
        400,
        'LIGHTRAG_HOP_DEPTH_INVALID',
        'Multi-hop traversal depth must be between 1 and 3'
      );
    }
    const updatedPayload: LightRagGraphPayload = {
      ...existing.payload,
      hopDepth: input.hopDepth ?? existing.payload.hopDepth,
    };
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: updatedPayload,
      degradedFallback: input.status === 'LEXICAL_FALLBACK',
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
    });
  }

  public async deleteGraphSync(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamProgress(tenantId: string, id: string): Promise<string> {
    const rec = await this.getGraphSync(tenantId, id);
    return formatSseEvent('lightrag.graph.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      corpusNamespace: rec.payload.corpusNamespace,
      hopDepth: rec.payload.hopDepth,
      status: rec.status,
      version: rec.version,
      cloudEventType:
        'com.meridian.r12.r42_lightrag_multi_hop_context_enrichment.v1',
      checksum: rec.auditChecksum,
    });
  }
}
