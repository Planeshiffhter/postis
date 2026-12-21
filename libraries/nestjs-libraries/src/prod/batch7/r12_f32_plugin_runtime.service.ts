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
import { Batch7PrismaClientLike } from './r12_f31_sovereign_deploy.service';

export interface PluginExtensionPayload {
  contractVersion: 'internal.core.v1';
  ownerId: 'R12';
  pluginSlug: string;
  pluginVersion: string;
  capabilities: string[];
  bundleSha256: string;
  coldStartMs: number;
  withinColdStartSla: boolean;
  createdByActorId: string;
}

export interface CreatePluginExtensionInput {
  idempotencyKey: string;
  pluginSlug: string;
  pluginVersion: string;
  capabilities: string[];
  wasmSourceText: string;
  coldStartMs?: number;
}

export interface UpdatePluginExtensionInput {
  expectedVersion: number;
  status: 'ACTIVE' | 'SANDBOX_PAUSED' | 'DISABLED';
  capabilities?: string[];
}

const FORBIDDEN_CAPABILITIES = new Set([
  'fs:root',
  'net:unrestricted',
  'process:exec',
  'env:secrets',
]);

export function assertSafeCapabilities(capabilities: string[]): void {
  for (const cap of capabilities) {
    if (FORBIDDEN_CAPABILITIES.has(cap.trim().toLowerCase())) {
      throw new ProdDomainError(
        400,
        'PLUGIN_CAPABILITY_FORBIDDEN',
        `Privileged capability "${cap}" is forbidden in the sandboxed hook runtime`
      );
    }
  }
}

@Injectable()
export class R12F32PluginRuntimeService {
  private readonly repo: PostisPrismaEntityRepository<PluginExtensionPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch7PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<PluginExtensionPayload>(
      'R12-F32',
      'com.meridian.r12.sandboxed_plugin_marketplace_hook_runtime.v1',
      () => db.postisInstalledExtensionsF32,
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

  public async installPlugin(
    tenantId: string,
    actorId: string,
    input: CreatePluginExtensionInput
  ): Promise<ProdEntityRecord<PluginExtensionPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    if (this.circuitBreaker.isOpen(tenantId)) {
      throw new ProdDomainError(
        503,
        'CIRCUIT_BREAKER_OPEN',
        'Circuit breaker is open for tenant'
      );
    }

    assertSafeCapabilities(input.capabilities);

    const degraded = this.degradedTenants.has(tenantId);
    const measuredMs = Math.max(1, Math.round(performance.now() - start));
    const coldStartMs = input.coldStartMs ?? measuredMs;
    const bundleSha256 = createHash('sha256')
      .update(
        `${tenantId}|${input.pluginSlug}|${input.pluginVersion}|${input.wasmSourceText}`
      )
      .digest('hex');

    const payload: PluginExtensionPayload = {
      contractVersion: 'internal.core.v1',
      ownerId: 'R12',
      pluginSlug: input.pluginSlug,
      pluginVersion: input.pluginVersion,
      capabilities: input.capabilities,
      bundleSha256,
      coldStartMs,
      withinColdStartSla: coldStartMs < 20,
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: degraded ? 'SANDBOX_PAUSED' : 'ACTIVE',
        payload,
        degradedFallback: degraded,
        latencyMs: measuredMs,
      });
      return res.record;
    } catch (err) {
      this.circuitBreaker.recordFailure(tenantId);
      throw err;
    }
  }

  public async listPlugins(
    tenantId: string
  ): Promise<ProdEntityRecord<PluginExtensionPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getPlugin(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<PluginExtensionPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'PLUGIN_EXTENSION_NOT_FOUND',
        `Plugin extension "${id}" not found`
      );
    }
    if (
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F32',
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

  public async updatePlugin(
    tenantId: string,
    id: string,
    input: UpdatePluginExtensionInput
  ): Promise<ProdEntityRecord<PluginExtensionPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.getPlugin(tenantId, id);
    if (input.capabilities) {
      assertSafeCapabilities(input.capabilities);
    }
    const updatedPayload: PluginExtensionPayload = {
      ...existing.payload,
      capabilities: input.capabilities ?? existing.payload.capabilities,
    };
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: updatedPayload,
      degradedFallback: input.status === 'SANDBOX_PAUSED',
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
    });
  }

  public async deletePlugin(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamProgress(tenantId: string, id: string): Promise<string> {
    const rec = await this.getPlugin(tenantId, id);
    return formatSseEvent('plugin.runtime.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      pluginSlug: rec.payload.pluginSlug,
      coldStartMs: rec.payload.coldStartMs,
      status: rec.status,
      version: rec.version,
      cloudEventType:
        'com.meridian.r12.sandboxed_plugin_marketplace_hook_runtime.v1',
      checksum: rec.auditChecksum,
    });
  }
}
