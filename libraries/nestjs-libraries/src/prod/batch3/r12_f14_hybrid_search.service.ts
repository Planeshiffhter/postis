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
import { Batch3PrismaClientLike } from './r12_f11_telemetry_slo.service';

export interface SearchDocumentInput {
  docId: string;
  text: string;
  embedding: number[];
}

export interface RankedSearchResult {
  docId: string;
  bm25Score: number;
  cosineScore: number;
  rrfScore: number;
}

export interface HybridSearchCheckpointPayload {
  contractVersion: 'contracts.search.hybrid.http.v1';
  ownerId: 'OWN-07';
  indexName: string;
  query: string;
  checkpointCursor: string;
  searchMode: 'HYBRID_RRF' | 'LEXICAL_FALLBACK';
  indexedDocumentCount: number;
  topResults: RankedSearchResult[];
  withinP95Sla: boolean;
  createdByActorId: string;
}

export interface CreateHybridSearchCheckpointInput {
  idempotencyKey: string;
  indexName: string;
  query: string;
  queryEmbedding: number[];
  checkpointCursor: string;
  documents: SearchDocumentInput[];
  topK?: number;
}

export interface UpdateHybridSearchCheckpointInput {
  expectedVersion: number;
  status: 'SYNCED' | 'REINDEXING' | 'PAUSED';
  checkpointCursor?: string;
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 0);
}

function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

function runHybridRrf(
  query: string,
  queryEmbedding: number[],
  documents: SearchDocumentInput[],
  degradedLexicalOnly: boolean,
  topK: number
): RankedSearchResult[] {
  const queryTerms = tokenize(query);
  const docTokens = documents.map((d) => tokenize(d.text));
  const avgDocLen =
    docTokens.reduce((acc, t) => acc + t.length, 0) /
    Math.max(1, docTokens.length);
  const k1 = 1.5;
  const b = 0.75;
  const totalDocs = documents.length;

  const bm25Scores = documents.map((doc, idx) => {
    const tokens = docTokens[idx];
    const docLen = tokens.length || 1;
    let score = 0;
    for (const term of queryTerms) {
      const tf = tokens.filter((t) => t === term).length;
      if (tf === 0) continue;
      const df = docTokens.filter((t) => t.includes(term)).length;
      const idf = Math.log((totalDocs - df + 0.5) / (df + 0.5) + 1);
      score +=
        (idf * (tf * (k1 + 1))) /
        (tf + k1 * (1 - b + (b * docLen) / avgDocLen));
    }
    return { docId: doc.docId, bm25Score: Number(score.toFixed(6)) };
  });

  const vecScores = documents.map((doc) => ({
    docId: doc.docId,
    cosineScore: degradedLexicalOnly
      ? 0
      : Number(cosineSimilarity(queryEmbedding, doc.embedding).toFixed(6)),
  }));

  const lexRanked = [...bm25Scores].sort((a, b2) => b2.bm25Score - a.bm25Score);
  const vecRanked = [...vecScores].sort(
    (a, b2) => b2.cosineScore - a.cosineScore
  );

  const rrfK = 60;
  const results: RankedSearchResult[] = documents.map((doc, idx) => {
    const lexRank = lexRanked.findIndex((r) => r.docId === doc.docId) + 1;
    const vecRank = vecRanked.findIndex((r) => r.docId === doc.docId) + 1;
    const rrfScore = degradedLexicalOnly
      ? 1 / (rrfK + lexRank)
      : 1 / (rrfK + lexRank) + 1 / (rrfK + vecRank);
    return {
      docId: doc.docId,
      bm25Score: bm25Scores[idx].bm25Score,
      cosineScore: vecScores[idx].cosineScore,
      rrfScore: Number(rrfScore.toFixed(6)),
    };
  });

  return results
    .sort((a, b2) => b2.rrfScore - a.rrfScore)
    .slice(0, Math.max(1, topK));
}

@Injectable()
export class R12F14HybridSearchService {
  private readonly repo: PostisPrismaEntityRepository<HybridSearchCheckpointPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch3PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<HybridSearchCheckpointPayload>(
      'R12-F14',
      'com.meridian.r12.r24_hybrid_lexical_vector_search_adapter.v1',
      () => db.postisSearchSyncCheckpointsF14,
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

  public async executeHybridSearch(
    tenantId: string,
    actorId: string,
    input: CreateHybridSearchCheckpointInput
  ): Promise<ProdEntityRecord<HybridSearchCheckpointPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const startedAt = performance.now();
    const degraded = this.isTenantDegraded(tenantId);

    const topResults = runHybridRrf(
      input.query,
      input.queryEmbedding,
      input.documents,
      degraded,
      input.topK ?? 5
    );
    const searchMs = Math.max(0, Math.round(performance.now() - startedAt));

    const payload: HybridSearchCheckpointPayload = {
      contractVersion: 'contracts.search.hybrid.http.v1',
      ownerId: 'OWN-07',
      indexName: input.indexName,
      query: input.query,
      checkpointCursor: input.checkpointCursor,
      searchMode: degraded ? 'LEXICAL_FALLBACK' : 'HYBRID_RRF',
      indexedDocumentCount: input.documents.length,
      topResults,
      withinP95Sla: searchMs < 45,
      createdByActorId: actorId,
    };

    const res = await this.repo.createIdempotent({
      tenantId,
      idempotencyKey: input.idempotencyKey,
      status: degraded ? 'DEGRADED_LEXICAL' : 'SYNCED',
      payload,
      degradedFallback: degraded,
      latencyMs: searchMs,
      quotaCost: 1,
    });
    return res.record;
  }

  public async listCheckpoints(
    tenantId: string
  ): Promise<ProdEntityRecord<HybridSearchCheckpointPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getCheckpoint(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<HybridSearchCheckpointPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'SEARCH_CHECKPOINT_NOT_FOUND',
        `Record "${id}" not found`
      );
    }
    return rec;
  }

  public async updateCheckpoint(
    tenantId: string,
    id: string,
    input: UpdateHybridSearchCheckpointInput
  ): Promise<ProdEntityRecord<HybridSearchCheckpointPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const startedAt = performance.now();
    const existing = await this.repo.getById(tenantId, id);
    if (!existing) {
      throw new ProdDomainError(
        404,
        'SEARCH_CHECKPOINT_NOT_FOUND',
        `Record "${id}" not found`
      );
    }
    if (
      existing.version === 1 &&
      !verifyAuditHmac(
        existing.auditChecksum,
        'R12-F14',
        existing.tenantId,
        existing.id,
        existing.version,
        existing.status,
        existing.payload,
        'GENESIS'
      )
    ) {
      throw new ProdDomainError(
        409,
        'AUDIT_HMAC_MISMATCH',
        'Audit checksum verification failed'
      );
    }

    const nextPayload: HybridSearchCheckpointPayload = {
      ...existing.payload,
      checkpointCursor:
        input.checkpointCursor ?? existing.payload.checkpointCursor,
    };

    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: nextPayload,
      degradedFallback: this.isTenantDegraded(tenantId),
      latencyMs: Math.max(0, Math.round(performance.now() - startedAt)),
    });
  }

  public async deleteCheckpoint(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamProgress(tenantId: string, id: string): Promise<string> {
    const record = await this.repo.getById(tenantId, id);
    if (!record) {
      throw new ProdDomainError(
        404,
        'SEARCH_CHECKPOINT_NOT_FOUND',
        `Record "${id}" not found`
      );
    }
    return formatSseEvent('search.hybrid.progress', {
      id: record.id,
      tenantId: record.tenantId,
      indexName: record.payload.indexName,
      searchMode: record.payload.searchMode,
      status: record.status,
      resultCount: record.payload.topResults.length,
      version: record.version,
      cloudEventType:
        'com.meridian.r12.r24_hybrid_lexical_vector_search_adapter.v1',
      checksum: record.auditChecksum,
    });
  }
}
