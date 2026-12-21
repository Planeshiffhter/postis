import { createHash, createHmac } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { performance } from 'perf_hooks';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { getValidatedSigningSecret } from '@gitroom/nestjs-libraries/security/postis-env';
import {
  formatSseEvent,
  PostisPrismaEntityRepository,
  ProdDomainError,
  ProdEntityRecord,
  TenantCircuitBreaker,
  TenantRateLimiter,
  verifyAuditHmac,
} from '../batch1/batch1.repository';
import { Batch9PrismaClientLike } from './r12_f41_agency_portal.service';

export interface GenerativeVisualAssetPayload {
  contractVersion: 'internal.r17_visual_slot.v1';
  ownerId: 'R12';
  crossRepoRefs: ['R17', 'R38'];
  brandLoraModelId: string;
  promptDigest: string;
  c2paProvenanceHash: string;
  c2paSignatureHex: string;
  r38NsfwScore: number;
  ctrUpliftPct: number;
  createdByActorId: string;
}

export interface CreateGenerativeVisualInput {
  idempotencyKey: string;
  brandLoraModelId: string;
  promptText: string;
  r38NsfwScore: number;
  ctrUpliftPct?: number;
}

export interface UpdateGenerativeVisualInput {
  expectedVersion: number;
  status: 'VERIFIED' | 'PUBLISHED' | 'QUARANTINED';
  ctrUpliftPct?: number;
}

const NSFW_BLOCK_THRESHOLD = 0.25;

@Injectable()
export class R12F45GenerativeVisualService {
  private readonly repo: PostisPrismaEntityRepository<GenerativeVisualAssetPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch9PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<GenerativeVisualAssetPayload>(
      'R12-F45',
      'com.meridian.r12.r17_generative_visual_asset_slot.v1',
      () => db.postisGenerativeVisualAssetsF45,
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

  public async createVisualAsset(
    tenantId: string,
    actorId: string,
    input: CreateGenerativeVisualInput
  ): Promise<ProdEntityRecord<GenerativeVisualAssetPayload>> {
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
        'R17_VISUAL_SLOT_DEGRADED_FAIL_CLOSED',
        'R17 generative visual pipeline is degraded'
      );
    }

    if (input.r38NsfwScore >= NSFW_BLOCK_THRESHOLD) {
      throw new ProdDomainError(
        400,
        'NSFW_VISION_GUARD_BLOCKED',
        `R38 vision guard blocked asset: NSFW score ${input.r38NsfwScore} >= ${NSFW_BLOCK_THRESHOLD}`
      );
    }

    const promptDigest = createHash('sha256')
      .update(`${tenantId}|${input.brandLoraModelId}|${input.promptText}`)
      .digest('hex');

    const c2paProvenanceHash = createHash('sha256')
      .update(`c2pa:v2|R17|${input.brandLoraModelId}|${promptDigest}`)
      .digest('hex');

    const c2paSignatureHex = createHmac('sha256', getValidatedSigningSecret())
      .update(`${tenantId}|${c2paProvenanceHash}`)
      .digest('hex');

    const latencyMs = Math.max(1, Math.round(performance.now() - start));
    const payload: GenerativeVisualAssetPayload = {
      contractVersion: 'internal.r17_visual_slot.v1',
      ownerId: 'R12',
      crossRepoRefs: ['R17', 'R38'],
      brandLoraModelId: input.brandLoraModelId,
      promptDigest,
      c2paProvenanceHash,
      c2paSignatureHex,
      r38NsfwScore: input.r38NsfwScore,
      ctrUpliftPct: input.ctrUpliftPct ?? 25,
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: 'VERIFIED',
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

  public async listAssets(
    tenantId: string
  ): Promise<ProdEntityRecord<GenerativeVisualAssetPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getAsset(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<GenerativeVisualAssetPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'VISUAL_ASSET_NOT_FOUND',
        `Generative visual asset "${id}" not found`
      );
    }
    if (
      rec.version === 1 &&
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F45',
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

  public async updateAsset(
    tenantId: string,
    id: string,
    input: UpdateGenerativeVisualInput
  ): Promise<ProdEntityRecord<GenerativeVisualAssetPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.getAsset(tenantId, id);
    if (existing.status === 'QUARANTINED' && input.status === 'PUBLISHED') {
      throw new ProdDomainError(
        409,
        'QUARANTINED_ASSET_IMMUTABLE',
        'Cannot publish a quarantined generative visual asset'
      );
    }

    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: {
        ...existing.payload,
        ctrUpliftPct: input.ctrUpliftPct ?? existing.payload.ctrUpliftPct,
      },
      degradedFallback: false,
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
    });
  }

  public async deleteAsset(
    tenantId: string,
    id: string
  ): Promise<{ deleted: true; id: string }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    await this.repo.deleteEntity(tenantId, id);
    return { deleted: true, id };
  }

  public async streamAsset(tenantId: string, id: string): Promise<string> {
    const rec = await this.getAsset(tenantId, id);
    return formatSseEvent('generative.visual.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      status: rec.status,
      brandLoraModelId: rec.payload.brandLoraModelId,
      c2paProvenanceHash: rec.payload.c2paProvenanceHash,
      ctrUpliftPct: rec.payload.ctrUpliftPct,
      version: rec.version,
    });
  }
}
