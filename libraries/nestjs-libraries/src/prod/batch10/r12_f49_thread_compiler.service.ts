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
import { Batch10PrismaClientLike } from './r12_f46_support_escalation.service';

export type ThreadPlatform = 'x' | 'threads' | 'linkedin' | 'bluesky';

const PLATFORM_CHAR_LIMITS: Record<ThreadPlatform, number> = {
  x: 280,
  bluesky: 300,
  threads: 500,
  linkedin: 3000,
};

export interface ThreadCarouselCompilationPayload {
  contractVersion: 'internal.thread_compiler.v1';
  ownerId: 'R12';
  crossRepoRefs: ['R09', 'R38'];
  platform: ThreadPlatform;
  charLimit: number;
  segments: string[];
  clippedSegments: number;
  chainedDelayMsPerSegment: number;
  createdByActorId: string;
}

export interface CreateThreadCompilationInput {
  idempotencyKey: string;
  platform: ThreadPlatform;
  sourceText: string;
  chainedDelayMsPerSegment?: number;
}

export interface UpdateThreadCompilationInput {
  expectedVersion: number;
  status: 'COMPILED' | 'QUEUED_BULLMQ' | 'PUBLISHED';
  chainedDelayMsPerSegment?: number;
}

export function compileZeroClipSegments(
  sourceText: string,
  limit: number
): string[] {
  const words = sourceText.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    throw new ProdDomainError(
      400,
      'EMPTY_THREAD_SOURCE',
      'Source text cannot be empty'
    );
  }
  const segments: string[] = [];
  let current = '';

  for (const word of words) {
    if (word.length > limit) {
      throw new ProdDomainError(
        400,
        'UNBREAKABLE_TOKEN_EXCEEDS_LIMIT',
        `Single token length ${word.length} exceeds platform limit ${limit}`
      );
    }
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= limit) {
      current = candidate;
    } else {
      segments.push(current);
      current = word;
    }
  }
  if (current) segments.push(current);
  return segments;
}

@Injectable()
export class R12F49ThreadCarouselCompilerService {
  private readonly repo: PostisPrismaEntityRepository<ThreadCarouselCompilationPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch10PrismaClientLike;
    this.repo =
      new PostisPrismaEntityRepository<ThreadCarouselCompilationPayload>(
        'R12-F49',
        'com.meridian.r12.native_thread_carousel_split_compiler.v1',
        () => db.postisThreadCarouselCompilationsF49,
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

  public async compileThread(
    tenantId: string,
    actorId: string,
    input: CreateThreadCompilationInput
  ): Promise<ProdEntityRecord<ThreadCarouselCompilationPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    if (this.circuitBreaker.isOpen(tenantId)) {
      throw new ProdDomainError(
        503,
        'CIRCUIT_BREAKER_OPEN',
        'Circuit breaker is open for tenant'
      );
    }
    if (this.degradedTenants.has(tenantId)) {
      throw new ProdDomainError(
        503,
        'THREAD_COMPILER_DEGRADED_FAIL_CLOSED',
        'Thread compiler service is degraded'
      );
    }

    const charLimit = PLATFORM_CHAR_LIMITS[input.platform];
    const segments = compileZeroClipSegments(input.sourceText, charLimit);
    const clippedSegments = segments.filter((s) => s.length > charLimit).length;
    const latencyMs = Math.max(1, Math.round(performance.now() - start));

    const payload: ThreadCarouselCompilationPayload = {
      contractVersion: 'internal.thread_compiler.v1',
      ownerId: 'R12',
      crossRepoRefs: ['R09', 'R38'],
      platform: input.platform,
      charLimit,
      segments,
      clippedSegments,
      chainedDelayMsPerSegment: input.chainedDelayMsPerSegment ?? 1500,
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: 'COMPILED',
        payload,
        degradedFallback: false,
        latencyMs,
      });
      return res.record;
    } catch (err) {
      this.circuitBreaker.recordFailure(tenantId);
      throw err;
    }
  }

  public async listCompilations(
    tenantId: string
  ): Promise<ProdEntityRecord<ThreadCarouselCompilationPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getCompilation(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<ThreadCarouselCompilationPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'THREAD_COMPILATION_NOT_FOUND',
        `Thread compilation "${id}" not found`
      );
    }
    if (
      rec.version === 1 &&
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F49',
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

  public async updateCompilation(
    tenantId: string,
    id: string,
    input: UpdateThreadCompilationInput
  ): Promise<ProdEntityRecord<ThreadCarouselCompilationPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.getCompilation(tenantId, id);
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: {
        ...existing.payload,
        chainedDelayMsPerSegment:
          input.chainedDelayMsPerSegment ??
          existing.payload.chainedDelayMsPerSegment,
      },
      degradedFallback: false,
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
    });
  }

  public async deleteCompilation(
    tenantId: string,
    id: string
  ): Promise<{ deleted: true; id: string }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    await this.repo.deleteEntity(tenantId, id);
    return { deleted: true, id };
  }

  public async streamCompilation(
    tenantId: string,
    id: string
  ): Promise<string> {
    const rec = await this.getCompilation(tenantId, id);
    return formatSseEvent('thread.compiler.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      status: rec.status,
      platform: rec.payload.platform,
      segmentCount: rec.payload.segments.length,
      clippedSegments: rec.payload.clippedSegments,
      version: rec.version,
    });
  }
}
