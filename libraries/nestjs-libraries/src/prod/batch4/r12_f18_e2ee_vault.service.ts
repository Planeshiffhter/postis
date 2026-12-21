import { Injectable } from '@nestjs/common';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'crypto';
import { performance } from 'perf_hooks';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { getValidatedAuditSecret } from '@gitroom/nestjs-libraries/security/postis-env';
import {
  formatSseEvent,
  PostisPrismaEntityRepository,
  ProdDomainError,
  ProdEntityRecord,
  TenantCircuitBreaker,
  TenantRateLimiter,
  verifyAuditHmac,
} from '../batch1/batch1.repository';
import { Batch4PrismaClientLike } from './r12_f16_sdk_grants.service';

export interface E2eeVaultPayload {
  contractVersion: 'contracts.auth.rebac.grpc.v1';
  ownerId: 'OWN-19';
  vaultLabel: string;
  keyId: string;
  algorithm: 'aes-256-gcm';
  ciphertextHex: string;
  ivHex: string;
  authTagHex: string;
  plaintextSha256: string;
  allowedReaders: string[];
  withinRebacSla: boolean;
  createdByActorId: string;
}

export interface CreateE2eeVaultInput {
  idempotencyKey: string;
  vaultLabel: string;
  keyId: string;
  sensitivePlaintext: string;
  allowedReaders: string[];
}

export interface UpdateE2eeVaultInput {
  expectedVersion: number;
  status: 'SEALED' | 'ROTATED' | 'DESTROYED';
  allowedReaders?: string[];
}

function deriveAes256Key(tenantId: string, keyId: string): Buffer {
  const masterSecret = getValidatedAuditSecret();
  return createHash('sha256')
    .update(`${masterSecret}:${tenantId}:${keyId}`)
    .digest();
}

export function encryptVaultSecret(
  tenantId: string,
  keyId: string,
  plaintext: string
): {
  ciphertextHex: string;
  ivHex: string;
  authTagHex: string;
  plaintextSha256: string;
} {
  const key = deriveAes256Key(tenantId, keyId);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return {
    ciphertextHex: encrypted.toString('hex'),
    ivHex: iv.toString('hex'),
    authTagHex: authTag.toString('hex'),
    plaintextSha256: createHash('sha256').update(plaintext).digest('hex'),
  };
}

export function decryptVaultSecret(
  tenantId: string,
  keyId: string,
  ciphertextHex: string,
  ivHex: string,
  authTagHex: string
): string {
  const key = deriveAes256Key(tenantId, keyId);
  const decipher = createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(ivHex, 'hex')
  );
  decipher.setAuthTag(Buffer.from(authTagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(ciphertextHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

@Injectable()
export class R12F18E2eeVaultService {
  private readonly repo: PostisPrismaEntityRepository<E2eeVaultPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch4PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<E2eeVaultPayload>(
      'R12-F18',
      'com.meridian.r12.r08_zero_knowledge_e2ee_sensitive_vault_mode.v1',
      () => db.postisSecurityAuditLedgerF18,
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

  public async sealVaultEntry(
    tenantId: string,
    actorId: string,
    input: CreateE2eeVaultInput
  ): Promise<ProdEntityRecord<E2eeVaultPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const startedAt = performance.now();

    if (this.isTenantDegraded(tenantId)) {
      throw new ProdDomainError(
        503,
        'E2EE_VAULT_DEGRADED_FAIL_CLOSED',
        'Zero-knowledge vault writes fail closed while ReBAC/KMS is degraded'
      );
    }

    const sealed = encryptVaultSecret(
      tenantId,
      input.keyId,
      input.sensitivePlaintext
    );
    const elapsedMs = Math.max(0, Math.round(performance.now() - startedAt));

    const payload: E2eeVaultPayload = {
      contractVersion: 'contracts.auth.rebac.grpc.v1',
      ownerId: 'OWN-19',
      vaultLabel: input.vaultLabel,
      keyId: input.keyId,
      algorithm: 'aes-256-gcm',
      ciphertextHex: sealed.ciphertextHex,
      ivHex: sealed.ivHex,
      authTagHex: sealed.authTagHex,
      plaintextSha256: sealed.plaintextSha256,
      allowedReaders: Array.from(new Set([actorId, ...input.allowedReaders])),
      withinRebacSla: elapsedMs < 6,
      createdByActorId: actorId,
    };

    const res = await this.repo.createIdempotent({
      tenantId,
      idempotencyKey: input.idempotencyKey,
      status: 'SEALED',
      payload,
      degradedFallback: false,
      latencyMs: elapsedMs,
      quotaCost: 1,
    });
    return res.record;
  }

  public async decryptEntryForActor(
    tenantId: string,
    actorId: string,
    id: string
  ): Promise<string> {
    const rec = await this.getVaultEntry(tenantId, id);
    if (!rec.payload.allowedReaders.includes(actorId)) {
      throw new ProdDomainError(
        403,
        'VAULT_REBAC_DENIED',
        `Actor "${actorId}" is not authorized in Zanzibar reader graph for vault entry "${id}"`
      );
    }
    return decryptVaultSecret(
      tenantId,
      rec.payload.keyId,
      rec.payload.ciphertextHex,
      rec.payload.ivHex,
      rec.payload.authTagHex
    );
  }

  public async listVaultEntries(
    tenantId: string
  ): Promise<ProdEntityRecord<E2eeVaultPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getVaultEntry(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<E2eeVaultPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'VAULT_ENTRY_NOT_FOUND',
        `Vault entry "${id}" not found`
      );
    }
    return rec;
  }

  public async updateVaultEntry(
    tenantId: string,
    id: string,
    input: UpdateE2eeVaultInput
  ): Promise<ProdEntityRecord<E2eeVaultPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const startedAt = performance.now();
    const existing = await this.getVaultEntry(tenantId, id);
    if (
      existing.version === 1 &&
      !verifyAuditHmac(
        existing.auditChecksum,
        'R12-F18',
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

    const nextPayload: E2eeVaultPayload = {
      ...existing.payload,
      allowedReaders: input.allowedReaders
        ? Array.from(new Set(input.allowedReaders))
        : existing.payload.allowedReaders,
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

  public async deleteVaultEntry(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamProgress(tenantId: string, id: string): Promise<string> {
    const rec = await this.getVaultEntry(tenantId, id);
    return formatSseEvent('vault.e2ee.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      vaultLabel: rec.payload.vaultLabel,
      algorithm: rec.payload.algorithm,
      status: rec.status,
      version: rec.version,
      cloudEventType:
        'com.meridian.r12.r08_zero_knowledge_e2ee_sensitive_vault_mode.v1',
      checksum: rec.auditChecksum,
    });
  }
}
