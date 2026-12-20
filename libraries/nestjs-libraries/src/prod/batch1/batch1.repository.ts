import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from 'crypto';
import { getValidatedAuditSecret } from '@gitroom/nestjs-libraries/security/postis-env';

export interface CloudEventEnvelope<TData> {
  specversion: '1.0';
  id: string;
  source: string;
  type: string;
  subject: string;
  time: string;
  datacontenttype: 'application/json';
  tenantid: string;
  data: TData;
}

export interface ProdEntityRecord<TPayload> {
  id: string;
  tenantId: string;
  idempotencyKey: string;
  version: number;
  status: string;
  payload: TPayload;
  auditChecksum: string;
  degradedFallback: boolean;
  latencyMs: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  cloudEvent?: CloudEventEnvelope<{
    entityId: string;
    status: string;
    version: number;
    auditChecksum: string;
  }>;
}

export class ProdDomainError extends Error {
  public readonly statusCode: 400 | 403 | 404 | 409 | 422 | 429 | 503;
  public readonly code: string;
  public readonly retryable: boolean;
  public readonly degradedFallbackUsed: boolean;
  public readonly correlationId: string;

  constructor(
    statusCode: 400 | 403 | 404 | 409 | 422 | 429 | 503,
    code: string,
    message: string,
    opts?: {
      retryable?: boolean;
      degradedFallbackUsed?: boolean;
      correlationId?: string;
    }
  ) {
    super(message);
    this.name = 'ProdDomainError';
    this.statusCode = statusCode;
    this.code = code;
    this.retryable = opts?.retryable ?? statusCode >= 500;
    this.degradedFallbackUsed = opts?.degradedFallbackUsed ?? false;
    this.correlationId = opts?.correlationId ?? randomUUID();
  }

  public toEnvelope(): {
    code: string;
    message: string;
    retryable: boolean;
    degraded_fallback_used: boolean;
    correlation_id: string;
  } {
    return {
      code: this.code,
      message: this.message,
      retryable: this.retryable,
      degraded_fallback_used: this.degradedFallbackUsed,
      correlation_id: this.correlationId,
    };
  }
}

export interface PrismaEntityRow {
  id: string;
  tenant_id: string;
  idempotency_key: string;
  version: number;
  status: string;
  payload_json: unknown;
  audit_checksum: string;
  degraded_fallback: boolean;
  latency_ms: number;
  created_at: Date | string;
  updated_at: Date | string;
  deleted_at: Date | string | null;
}

export interface PrismaModelDelegate {
  create: (args: { data: Record<string, unknown> }) => Promise<PrismaEntityRow>;
  findFirst: (args: {
    where: Record<string, unknown>;
  }) => Promise<PrismaEntityRow | null>;
  findMany: (args: {
    where: Record<string, unknown>;
    orderBy?: Record<string, unknown>;
  }) => Promise<PrismaEntityRow[]>;
  updateMany: (args: {
    where: Record<string, unknown>;
    data: Record<string, unknown>;
  }) => Promise<{ count: number }>;
}

export interface PrismaQuotaLedgerDelegate {
  create: (args: { data: Record<string, unknown> }) => Promise<unknown>;
  findMany: (args: {
    where: Record<string, unknown>;
  }) => Promise<Array<{ units: number }>>;
}

export interface PrismaChildTableDelegate<TRow> {
  create: (args: { data: Record<string, unknown> }) => Promise<TRow>;
  findMany: (args: { where: Record<string, unknown> }) => Promise<TRow[]>;
  deleteMany: (args: {
    where: Record<string, unknown>;
  }) => Promise<{ count: number }>;
}

export interface Batch1PrismaClientLike {
  postisCoreF01SocialSchedule: PrismaModelDelegate;
  postisCoreF02ViralHookThread: PrismaModelDelegate;
  postisCoreF03ShortFormVideoJob: PrismaModelDelegate;
  postisCoreF03VideoAsset: PrismaChildTableDelegate<{
    id: string;
    tenant_id: string;
    job_id: string;
    scene_index: number;
    caption: string;
    duration_sec: number;
    deleted_at: Date | string | null;
  }>;
  postisCoreF04CreativeAbExperiment: PrismaModelDelegate;
  postisCoreF05SocialInboxTriage: PrismaModelDelegate;
  postisCoreF05InboxMessage: PrismaChildTableDelegate<{
    id: string;
    tenant_id: string;
    cluster_id: string;
    message_id: string;
    channel: string;
    author_handle: string;
    body: string;
    priority: string;
    deleted_at: Date | string | null;
  }>;
  postisTenantQuotaLedger: PrismaQuotaLedgerDelegate;
}

export function buildCloudEvent<TData>(params: {
  type: string;
  source: string;
  subject: string;
  tenantId: string;
  data: TData;
}): CloudEventEnvelope<TData> {
  return {
    specversion: '1.0',
    id: randomUUID(),
    source: params.source,
    type: params.type,
    subject: params.subject,
    time: new Date().toISOString(),
    datacontenttype: 'application/json',
    tenantid: params.tenantId,
    data: params.data,
  };
}

export function formatSseEvent(eventName: string, data: unknown): string {
  return `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  const keys = Object.keys(value as Record<string, unknown>).sort();
  return `{${keys
    .map(
      (k) =>
        `${JSON.stringify(k)}:${canonicalJson(
          (value as Record<string, unknown>)[k]
        )}`
    )
    .join(',')}}`;
}

export function computeAuditHmac(
  featureId: string,
  tenantId: string,
  entityId: string,
  version: number,
  status: string,
  payload: unknown,
  previousChecksum = 'GENESIS'
): string {
  const material = `${featureId}|${tenantId}|${entityId}|${version}|${status}|${previousChecksum}|${canonicalJson(
    payload
  )}`;
  return createHmac('sha256', getValidatedAuditSecret())
    .update(material, 'utf8')
    .digest('hex');
}

export function verifyAuditHmac(
  expectedChecksum: string,
  featureId: string,
  tenantId: string,
  entityId: string,
  version: number,
  status: string,
  payload: unknown,
  previousChecksum = 'GENESIS'
): boolean {
  const computed = computeAuditHmac(
    featureId,
    tenantId,
    entityId,
    version,
    status,
    payload,
    previousChecksum
  );
  const a = Buffer.from(expectedChecksum, 'utf8');
  const b = Buffer.from(computed, 'utf8');
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

export function encryptSensitiveText(plaintext: string): string {
  const key = createHash('sha256')
    .update(getValidatedAuditSecret(), 'utf8')
    .digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${authTag.toString(
    'base64url'
  )}.${encrypted.toString('base64url')}`;
}

export function decryptSensitiveText(ciphertext: string): string {
  const parts = ciphertext.split('.');
  if (parts.length !== 3) {
    throw new ProdDomainError(
      400,
      'INVALID_CIPHERTEXT',
      'Malformed ciphertext'
    );
  }
  const key = createHash('sha256')
    .update(getValidatedAuditSecret(), 'utf8')
    .digest();
  const iv = Buffer.from(parts[0], 'base64url');
  const authTag = Buffer.from(parts[1], 'base64url');
  const encrypted = Buffer.from(parts[2], 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString(
    'utf8'
  );
}

/**
 * Validates that a directed graph of node IDs and edges is a cycle-free DAG
 * using Kahn's topological sort algorithm. Throws 400 DAG_CYCLE_DETECTED on cycle.
 */
export function assertAcyclicDag(
  nodes: string[],
  edges: Array<{ from: string; to: string }>
): string[] {
  const nodeSet = new Set(nodes);
  const inDegree = new Map<string, number>();
  const adjacency = new Map<string, string[]>();

  for (const node of nodeSet) {
    inDegree.set(node, 0);
    adjacency.set(node, []);
  }

  for (const edge of edges) {
    if (!nodeSet.has(edge.from) || !nodeSet.has(edge.to)) {
      throw new ProdDomainError(
        400,
        'INVALID_DAG_EDGE',
        `Edge ${edge.from} -> ${edge.to} references unknown node`
      );
    }
    if (edge.from === edge.to) {
      throw new ProdDomainError(
        400,
        'DAG_CYCLE_DETECTED',
        `Self-cycle detected on node "${edge.from}"`
      );
    }
    adjacency.get(edge.from)!.push(edge.to);
    inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1);
  }

  const queue: string[] = [];
  for (const [node, deg] of inDegree.entries()) {
    if (deg === 0) {
      queue.push(node);
    }
  }

  const ordered: string[] = [];
  while (queue.length > 0) {
    const current = queue.shift()!;
    ordered.push(current);
    for (const neighbor of adjacency.get(current) ?? []) {
      const nextDeg = (inDegree.get(neighbor) ?? 0) - 1;
      inDegree.set(neighbor, nextDeg);
      if (nextDeg === 0) {
        queue.push(neighbor);
      }
    }
  }

  if (ordered.length !== nodeSet.size) {
    throw new ProdDomainError(
      400,
      'DAG_CYCLE_DETECTED',
      'Directed graph contains a cycle and cannot be scheduled'
    );
  }

  return ordered;
}

/**
 * Per-tenant sliding-window circuit breaker (5 failures within 30s).
 */
export class TenantCircuitBreaker {
  private readonly failureTimestamps = new Map<string, number[]>();

  constructor(
    private readonly maxFailures = 5,
    private readonly windowMs = 30_000
  ) {}

  public recordFailure(tenantId: string): boolean {
    const now = Date.now();
    const recent = (this.failureTimestamps.get(tenantId) ?? []).filter(
      (ts) => now - ts <= this.windowMs
    );
    recent.push(now);
    this.failureTimestamps.set(tenantId, recent);
    return recent.length >= this.maxFailures;
  }

  public isOpen(tenantId: string): boolean {
    const now = Date.now();
    const recent = (this.failureTimestamps.get(tenantId) ?? []).filter(
      (ts) => now - ts <= this.windowMs
    );
    this.failureTimestamps.set(tenantId, recent);
    return recent.length >= this.maxFailures;
  }

  public reset(tenantId: string): void {
    this.failureTimestamps.delete(tenantId);
  }
}

/**
 * Per-tenant adaptive token-bucket rate limiter (throws 429 on exhaustion).
 */
export class TenantRateLimiter {
  private readonly buckets = new Map<
    string,
    { tokens: number; lastRefillMs: number }
  >();

  constructor(
    private readonly capacity = 60,
    private readonly refillPerSec = 1
  ) {}

  public consumeOrThrow(tenantId: string, tokens = 1): void {
    const now = Date.now();
    const current = this.buckets.get(tenantId) ?? {
      tokens: this.capacity,
      lastRefillMs: now,
    };
    const elapsedSec = (now - current.lastRefillMs) / 1000;
    const refilled = Math.min(
      this.capacity,
      current.tokens + elapsedSec * this.refillPerSec
    );
    if (refilled < tokens) {
      throw new ProdDomainError(
        429,
        'RATE_LIMIT_EXCEEDED',
        'Tenant rate limit exceeded; retry after backoff',
        { retryable: true }
      );
    }
    this.buckets.set(tenantId, {
      tokens: refilled - tokens,
      lastRefillMs: now,
    });
  }
}

function rowToRecord<TPayload>(
  row: PrismaEntityRow
): ProdEntityRecord<TPayload> {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    idempotencyKey: row.idempotency_key,
    version: row.version,
    status: row.status,
    payload: row.payload_json as TPayload,
    auditChecksum: row.audit_checksum,
    degradedFallback: row.degraded_fallback,
    latencyMs: row.latency_ms,
    createdAt:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at),
    updatedAt:
      row.updated_at instanceof Date
        ? row.updated_at.toISOString()
        : String(row.updated_at),
    deletedAt:
      row.deleted_at === null
        ? null
        : row.deleted_at instanceof Date
        ? row.deleted_at.toISOString()
        : String(row.deleted_at),
  };
}

/**
 * Live Prisma-only repository — ZERO volatile in-memory entity Maps.
 * Every read/write/lock/delete/quota operation executes directly against Prisma delegates.
 */
export class PostisPrismaEntityRepository<TPayload> {
  constructor(
    private readonly featureId: string,
    private readonly eventType: string,
    private readonly getModelDelegate: () => PrismaModelDelegate,
    private readonly getQuotaDelegate: () => PrismaQuotaLedgerDelegate
  ) {}

  public async getQuotaConsumed(tenantId: string): Promise<number> {
    const entries = await this.getQuotaDelegate().findMany({
      where: { tenant_id: tenantId, feature_id: this.featureId },
    });
    return entries.reduce((sum, e) => sum + Number(e.units ?? 0), 0);
  }

  public async createIdempotent(params: {
    tenantId: string;
    idempotencyKey: string;
    status: string;
    payload: TPayload;
    degradedFallback: boolean;
    latencyMs: number;
    quotaCost?: number;
    quotaLimit?: number;
    previousChecksum?: string;
  }): Promise<{ record: ProdEntityRecord<TPayload>; deduplicated: boolean }> {
    const model = this.getModelDelegate();
    const existing = await model.findFirst({
      where: {
        tenant_id: params.tenantId,
        idempotency_key: params.idempotencyKey,
        deleted_at: null,
      },
    });
    if (existing) {
      return { record: rowToRecord<TPayload>(existing), deduplicated: true };
    }

    const cost = Math.max(0, params.quotaCost ?? 1);
    const limit = params.quotaLimit ?? 10_000;
    const consumed = await this.getQuotaConsumed(params.tenantId);
    if (consumed + cost > limit) {
      throw new ProdDomainError(
        429,
        'TENANT_QUOTA_EXCEEDED',
        `Tenant quota exceeded (${consumed}/${limit})`
      );
    }

    const id = randomUUID();
    const auditChecksum = computeAuditHmac(
      this.featureId,
      params.tenantId,
      id,
      1,
      params.status,
      params.payload,
      params.previousChecksum ?? 'GENESIS'
    );

    const createdRow = await model.create({
      data: {
        id,
        tenant_id: params.tenantId,
        idempotency_key: params.idempotencyKey,
        version: 1,
        status: params.status,
        payload_json: params.payload as Record<string, unknown>,
        audit_checksum: auditChecksum,
        degraded_fallback: params.degradedFallback,
        latency_ms: params.latencyMs,
      },
    });

    if (cost > 0) {
      await this.getQuotaDelegate().create({
        data: {
          id: randomUUID(),
          tenant_id: params.tenantId,
          feature_id: this.featureId,
          entity_id: id,
          units: cost,
        },
      });
    }

    const record = rowToRecord<TPayload>(createdRow);
    record.cloudEvent = buildCloudEvent({
      type: this.eventType,
      source: `/postis/${this.featureId.toLowerCase()}`,
      subject: record.id,
      tenantId: record.tenantId,
      data: {
        entityId: record.id,
        status: record.status,
        version: record.version,
        auditChecksum: record.auditChecksum,
      },
    });

    return { record, deduplicated: false };
  }

  public async getById(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<TPayload> | undefined> {
    const row = await this.getModelDelegate().findFirst({
      where: { id, tenant_id: tenantId, deleted_at: null },
    });
    return row ? rowToRecord<TPayload>(row) : undefined;
  }

  public async listByTenant(
    tenantId: string
  ): Promise<ProdEntityRecord<TPayload>[]> {
    const rows = await this.getModelDelegate().findMany({
      where: { tenant_id: tenantId, deleted_at: null },
      orderBy: { created_at: 'desc' },
    });
    return rows.map((r) => rowToRecord<TPayload>(r));
  }

  public async updateOptimistic(params: {
    tenantId: string;
    id: string;
    expectedVersion: number;
    status: string;
    payload: TPayload;
    degradedFallback: boolean;
    latencyMs: number;
  }): Promise<ProdEntityRecord<TPayload>> {
    const model = this.getModelDelegate();
    const currentRow = await model.findFirst({
      where: { id: params.id, tenant_id: params.tenantId, deleted_at: null },
    });
    if (!currentRow) {
      throw new ProdDomainError(
        404,
        'ENTITY_NOT_FOUND',
        `Entity "${params.id}" not found for tenant`
      );
    }
    const current = rowToRecord<TPayload>(currentRow);
    if (current.version !== params.expectedVersion) {
      throw new ProdDomainError(
        409,
        'VERSION_CONFLICT',
        `Optimistic lock conflict: expected version ${params.expectedVersion}, actual version ${current.version}`
      );
    }

    const nextVersion = current.version + 1;
    const auditChecksum = computeAuditHmac(
      this.featureId,
      params.tenantId,
      current.id,
      nextVersion,
      params.status,
      params.payload,
      current.auditChecksum
    );

    const res = await model.updateMany({
      where: {
        id: current.id,
        tenant_id: params.tenantId,
        version: params.expectedVersion,
        deleted_at: null,
      },
      data: {
        version: nextVersion,
        status: params.status,
        payload_json: params.payload as Record<string, unknown>,
        audit_checksum: auditChecksum,
        degraded_fallback: params.degradedFallback,
        latency_ms: params.latencyMs,
      },
    });
    if (res.count === 0) {
      throw new ProdDomainError(
        409,
        'VERSION_CONFLICT',
        'Database optimistic lock conflict'
      );
    }

    const refreshed = await model.findFirst({
      where: { id: current.id, tenant_id: params.tenantId, deleted_at: null },
    });
    if (!refreshed) {
      throw new ProdDomainError(
        404,
        'ENTITY_NOT_FOUND',
        'Entity vanished after update'
      );
    }
    return rowToRecord<TPayload>(refreshed);
  }

  /**
   * Soft-deletes the entity in Prisma and intentionally does NOT delete or decrement
   * rows in postis_tenant_quota_ledger (immutable quota accounting).
   */
  public async deleteEntity(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    const model = this.getModelDelegate();
    const res = await model.updateMany({
      where: { id, tenant_id: tenantId, deleted_at: null },
      data: { status: 'DELETED', deleted_at: new Date() },
    });
    if (res.count === 0) {
      throw new ProdDomainError(
        404,
        'ENTITY_NOT_FOUND',
        `Entity "${id}" not found for tenant`
      );
    }
    return {
      deleted: true,
      quotaConsumed: await this.getQuotaConsumed(tenantId),
    };
  }
}
