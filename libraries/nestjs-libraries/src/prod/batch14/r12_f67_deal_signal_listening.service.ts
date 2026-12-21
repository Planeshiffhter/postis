import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { performance } from 'node:perf_hooks';
import { PrismaService } from '../../database/prisma/prisma.service';
import {
  buildCloudEvent,
  formatSseEvent,
  TenantCircuitBreaker,
  TenantRateLimiter,
  PostisPrismaEntityRepository,
  ProdDomainError,
  ProdEntityRecord,
} from '../batch1/batch1.repository';
import { Batch14PrismaClientLike } from './r12_f66_wcag_alt_caption.service';

export type DealSignalStatus =
  | 'SQL_QUALIFIED'
  | 'FILTERED_NOISE'
  | 'ROUTED_TO_R26_SDR'
  | 'DISMISSED';

export interface DealSignalListeningPayload {
  contractVersion: 'internal.core.v1';
  ownerId: 'R12';
  platform: 'x' | 'linkedin' | 'reddit' | 'bluesky';
  authorHandle: string;
  postUrl: string;
  matchedKeywords: string[];
  publicPostOnly: true;
  r38IntentScore: number;
  r26IcpScore: number;
  intentTier: 'HIGH_INTENT' | 'EVALUATING' | 'PASSIVE';
  r26PipelineRouted: boolean;
  signalHashSha256: string;
  createdByActorId: string;
  cloudEventId: string;
}

export interface CreateDealSignalInput {
  idempotencyKey: string;
  platform: 'x' | 'linkedin' | 'reddit' | 'bluesky';
  authorHandle: string;
  postUrl: string;
  postText: string;
  matchedKeywords: string[];
  publicPostOnly: boolean;
  r38IntentScore: number;
  r26IcpScore: number;
}

export interface UpdateDealSignalInput {
  expectedVersion: number;
  status: DealSignalStatus;
}

@Injectable()
export class R12F67DealSignalListeningService {
  private readonly repo: PostisPrismaEntityRepository<DealSignalListeningPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch14PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<DealSignalListeningPayload>(
      'R12-F67',
      'com.meridian.r12.deal_signal_qualified.v1',
      () => db.postisDealSignalListeningF67,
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

  public async ingestSignal(
    tenantId: string,
    actorId: string,
    input: CreateDealSignalInput
  ): Promise<{
    record: ProdEntityRecord<DealSignalListeningPayload>;
    deduplicated: boolean;
  }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const started = performance.now();

    if (!input.publicPostOnly) {
      throw new ProdDomainError(
        403,
        'PRIVATE_POST_SCRAPE_FORBIDDEN',
        'Deal-signal listening only permits public posts (private/DM ingestion is forbidden)'
      );
    }

    const degraded = this.isTenantDegraded(tenantId);
    const qualifiesIcp = input.r26IcpScore >= 70 && input.r38IntentScore >= 65;
    const intentTier: 'HIGH_INTENT' | 'EVALUATING' | 'PASSIVE' =
      input.r38IntentScore >= 80
        ? 'HIGH_INTENT'
        : input.r38IntentScore >= 50
          ? 'EVALUATING'
          : 'PASSIVE';

    const status: DealSignalStatus = !qualifiesIcp
      ? 'FILTERED_NOISE'
      : degraded
        ? 'SQL_QUALIFIED'
        : 'ROUTED_TO_R26_SDR';

    const signalHashSha256 = createHash('sha256').update(
      `${input.platform}|${input.authorHandle}|${input.postUrl}|${input.postText}`
    ).digest('hex');

    const cloudEvent = buildCloudEvent({ type: 'com.meridian.r12.deal_signal_qualified.v1', source: `/tenants/${tenantId}/deal-signals`, subject: input.idempotencyKey, tenantId, data: {
        platform: input.platform,
        r26IcpScore: input.r26IcpScore,
        r38IntentScore: input.r38IntentScore,
        status,
      } });

    const payload: DealSignalListeningPayload = {
      contractVersion: 'internal.core.v1',
      ownerId: 'R12',
      platform: input.platform,
      authorHandle: input.authorHandle,
      postUrl: input.postUrl,
      matchedKeywords: input.matchedKeywords,
      publicPostOnly: true,
      r38IntentScore: input.r38IntentScore,
      r26IcpScore: input.r26IcpScore,
      intentTier,
      r26PipelineRouted: status === 'ROUTED_TO_R26_SDR',
      signalHashSha256,
      createdByActorId: actorId,
      cloudEventId: cloudEvent.id,
    };

    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    const res = await this.repo.createIdempotent({
      tenantId,
      idempotencyKey: input.idempotencyKey,
      status,
      payload,
      degradedFallback: degraded,
      latencyMs,
      quotaCost: 1,
    });
    return { record: res.record, deduplicated: res.deduplicated };
  }

  public listSignals(
    tenantId: string
  ): Promise<ProdEntityRecord<DealSignalListeningPayload>[]> {
    return this.repo.listByTenant(tenantId);
  }

  public getSignal(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<DealSignalListeningPayload>> {
    return this.repo.getById(tenantId, id);
  }

  public async updateSignal(
    tenantId: string,
    id: string,
    input: UpdateDealSignalInput
  ): Promise<ProdEntityRecord<DealSignalListeningPayload>> {
    const started = performance.now();
    const existing = await this.repo.getById(tenantId, id);
    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: {
        ...existing.payload,
        r26PipelineRouted: input.status === 'ROUTED_TO_R26_SDR',
      },
      degradedFallback: existing.degradedFallback,
      latencyMs,
    });
  }

  public deleteSignal(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamSignal(tenantId: string, id: string): Promise<string> {
    const rec = await this.repo.getById(tenantId, id);
    return (
      formatSseEvent('deal_signal.routed', {
        id: rec.id,
        status: rec.status,
        intentTier: rec.payload.intentTier,
        r26IcpScore: rec.payload.r26IcpScore,
      }) + formatSseEvent('done', { id: rec.id, checksum: rec.auditChecksum })
    );
  }
}
