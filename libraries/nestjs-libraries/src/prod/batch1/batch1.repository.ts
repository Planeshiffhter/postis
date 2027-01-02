import { Prisma, PrismaClient, PostisRevision } from '@prisma/client';
export {
  encryptSensitiveText,
  decryptSensitiveText,
} from '../../security/postis-cipher';
import { createHmac, randomUUID, timingSafeEqual } from 'crypto';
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
  return serialize(JSON.parse(JSON.stringify(value)));
}
function serialize(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => serialize(item)).join(',')}]`;
  }
  const keys = Object.keys(value as Record<string, unknown>).sort();
  return `{${keys
    .map(
      (k) =>
        `${JSON.stringify(k)}:${serialize(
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
  const material = canonicalJson([
    featureId,
    tenantId,
    entityId,
    version,
    status,
    previousChecksum,
    payload,
  ]);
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

export {
  TenantCircuitBreaker,
  TenantRateLimiter,
  TenantResilience,
} from './tenant-resilience';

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

type RevisionFields = Pick<
  PostisRevision,
  | 'tenant_id'
  | 'feature_id'
  | 'entity_id'
  | 'version'
  | 'status'
  | 'previous_checksum'
  | 'audit_checksum'
>;
function signLink(r: RevisionFields) {
  return createHmac('sha256', getValidatedAuditSecret())
    .update(
      canonicalJson([
        'postis:revision',
        r.tenant_id,
        r.feature_id,
        r.entity_id,
        r.version,
        r.status,
        r.previous_checksum,
        r.audit_checksum,
      ])
    )
    .digest('hex');
}

export function verifyAuditHmacChain(
  featureId: string,
  row: PrismaEntityRow,
  revisions: PostisRevision[]
): boolean {
  if (row.version < 1 || revisions.length !== row.version) return false;
  let previous = 'GENESIS';
  for (const [index, link] of revisions.entries()) {
    if (
      link.feature_id !== featureId ||
      link.tenant_id !== row.tenant_id ||
      link.entity_id !== row.id ||
      link.version !== index + 1 ||
      link.previous_checksum !== previous ||
      !/^[0-9a-f]{64}$/.test(link.proof) ||
      !timingSafeEqual(Buffer.from(signLink(link)), Buffer.from(link.proof))
    )
      return false;
    previous = link.audit_checksum;
  }
  const last = revisions[row.version - 1];
  return (
    previous === row.audit_checksum &&
    last.status === row.status &&
    verifyAuditHmac(
      row.audit_checksum,
      featureId,
      row.tenant_id,
      row.id,
      row.version,
      row.status,
      row.payload_json,
      last.previous_checksum
    )
  );
}

export class PostisPrismaEntityRepository<TPayload> {
  constructor(
    private readonly featureId: string,
    private readonly eventType: string,
    private readonly getModelDelegate: () => PrismaModelDelegate,
    private readonly getQuotaDelegate: () => PrismaQuotaLedgerDelegate
  ) {}

  // Resolve both models on the transaction client. A captured root delegate
  // would commit independently even inside an interactive transaction.
  private context() {
    const model = Prisma.getExtensionContext(
      this.getModelDelegate()
    ) as unknown as { $name: string; $parent: PrismaClient };
    const ledger = Prisma.getExtensionContext(
      this.getQuotaDelegate()
    ) as unknown as { $name: string; $parent: PrismaClient };
    if (
      !model?.$parent?.$transaction ||
      !model.$name?.startsWith('Postis') ||
      ledger?.$name !== 'PostisTenantQuotaLedger' ||
      model.$parent !== ledger.$parent
    )
      throw new Error(
        'A single Prisma client is required for Postis persistence'
      );
    const key = model.$name[0].toLowerCase() + model.$name.slice(1);
    return {
      db: model.$parent,
      model: (tx: Prisma.TransactionClient) =>
        (tx as unknown as Record<string, PrismaModelDelegate>)[key],
    };
  }

  private async consumed(db: Prisma.TransactionClient, tenantId: string) {
    const totals = await db.postisTenantQuotaLedger.aggregate({
      where: { tenant_id: tenantId, feature_id: this.featureId },
      _sum: { units: true },
    });
    return totals._sum.units ?? 0;
  }
  public getQuotaConsumed(tenantId: string) {
    return this.consumed(this.context().db, tenantId);
  }

  private async verify(db: Prisma.TransactionClient, rows: PrismaEntityRow[]) {
    if (!rows.length) return;
    const links = await db.postisRevision.findMany({
      where: {
        tenant_id: rows[0].tenant_id,
        feature_id: this.featureId,
        entity_id: { in: rows.map((r) => r.id) },
      },
      orderBy: { version: 'asc' },
    });
    const grouped = new Map<string, PostisRevision[]>();
    for (const link of links) {
      const history = grouped.get(link.entity_id) ?? [];
      history.push(link);
      grouped.set(link.entity_id, history);
    }
    for (const row of rows) {
      if (!verifyAuditHmacChain(this.featureId, row, grouped.get(row.id) ?? []))
        throw new ProdDomainError(
          409,
          'AUDIT_HMAC_MISMATCH',
          'Entity history failed verification'
        );
    }
  }
  private async append(
    tx: Prisma.TransactionClient,
    row: PrismaEntityRow,
    previous: string
  ) {
    const r = {
      tenant_id: row.tenant_id,
      feature_id: this.featureId,
      entity_id: row.id,
      version: row.version,
      status: row.status,
      previous_checksum: previous,
      audit_checksum: row.audit_checksum,
    };
    await tx.postisRevision.create({ data: { ...r, proof: signLink(r) } });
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
    createChildren?: (
      tx: Prisma.TransactionClient,
      id: string
    ) => Promise<void>;
  }): Promise<{ record: ProdEntityRecord<TPayload>; deduplicated: boolean }> {
    const { db, model } = this.context();
    const { tenantId, idempotencyKey, status } = params;
    const cost = params.quotaCost ?? 1,
      limit = params.quotaLimit ?? 10000;
    if (
      !tenantId?.trim() ||
      !idempotencyKey?.trim() ||
      idempotencyKey.length > 256 ||
      ![cost, limit].every(
        (v) => Number.isSafeInteger(v) && v >= 0 && v <= 2147483647
      )
    )
      throw new ProdDomainError(
        400,
        'INVALID_REQUEST',
        'Invalid tenant, key or quota'
      );
    const where = { tenant_id: tenantId, idempotency_key: idempotencyKey };
    const replay = async (
      tx: Prisma.TransactionClient,
      existing: PrismaEntityRow
    ) => {
      if (existing.deleted_at)
        throw new ProdDomainError(
          409,
          'KEY_RETIRED',
          'The idempotency key is retired'
        );
      await this.verify(tx, [existing]);
      return { record: rowToRecord<TPayload>(existing), deduplicated: true };
    };
    try {
      return await db.$transaction(
        async (tx) => {
          const lock = JSON.stringify([tenantId, this.featureId]);
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lock},0))`;
          const table = model(tx);
          const existing = await table.findFirst({ where });
          if (existing) return replay(tx, existing);
          const consumed = await this.consumed(tx, tenantId);
          if (consumed + cost > limit)
            throw new ProdDomainError(
              429,
              'TENANT_QUOTA_EXCEEDED',
              `Tenant quota exceeded (${consumed}/${limit})`
            );
          const id = randomUUID();
          const row = await table.create({
            data: {
              ...where,
              id,
              version: 1,
              status,
              payload_json: params.payload,
              audit_checksum: computeAuditHmac(
                this.featureId,
                tenantId,
                id,
                1,
                status,
                params.payload
              ),
              degraded_fallback: params.degradedFallback,
              latency_ms: params.latencyMs,
            },
          });
          if (cost > 0)
            await tx.postisTenantQuotaLedger.create({
              data: {
                id: randomUUID(),
                tenant_id: tenantId,
                feature_id: this.featureId,
                entity_id: id,
                units: cost,
              },
            });
          await params.createChildren?.(tx, id);
          await this.append(tx, row, 'GENESIS');
          const record = rowToRecord<TPayload>(row);
          record.cloudEvent = buildCloudEvent({
            type: this.eventType,
            source: '/postis/' + this.featureId,
            subject: id,
            tenantId,
            data: {
              entityId: id,
              status,
              version: 1,
              auditChecksum: record.auditChecksum,
            },
          });
          return { record, deduplicated: false };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted }
      );
    } catch (error) {
      if (
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== 'P2002'
      )
        throw error;
      // PostgreSQL aborts the failed transaction. Only replay a committed match.
      return db.$transaction(
        async (tx) => {
          const existing = await model(tx).findFirst({ where });
          if (!existing) throw error;
          return replay(tx, existing);
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead }
      );
    }
  }

  public getById(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<TPayload> | undefined> {
    const { db, model } = this.context();
    return db.$transaction(
      async (tx) => {
        const row = await model(tx).findFirst({
          where: { tenant_id: tenantId, id, deleted_at: null },
        });
        if (!row) return undefined;
        await this.verify(tx, [row]);
        return rowToRecord<TPayload>(row);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead }
    );
  }
  public listByTenant(tenantId: string): Promise<ProdEntityRecord<TPayload>[]> {
    const { db, model } = this.context();
    return db.$transaction(
      async (tx) => {
        const rows = await model(tx).findMany({
          where: { tenant_id: tenantId, deleted_at: null },
          orderBy: { created_at: 'desc' },
        });
        await this.verify(tx, rows);
        return rows.map((r) => rowToRecord<TPayload>(r));
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead }
    );
  }
  public async updateOptimistic(params: {
    tenantId: string;
    id: string;
    expectedVersion: number;
    status: string;
    payload: TPayload;
    degradedFallback: boolean;
    latencyMs: number;
  }) {
    return (await this.transition(params.tenantId, params.id, params)).record;
  }
  private async transition(
    tenantId: string,
    id: string,
    change?: {
      expectedVersion: number;
      status: string;
      payload: TPayload;
      degradedFallback: boolean;
      latencyMs: number;
    },
    removeChildren?: (tx: Prisma.TransactionClient) => Promise<void>
  ) {
    const { db, model } = this.context();
    return db.$transaction(async (tx) => {
      const lock = JSON.stringify([tenantId, this.featureId]);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lock},0))`;
      const table = model(tx);
      const where: Record<string, unknown> = {
        tenant_id: tenantId,
        id,
        deleted_at: null,
      };
      const row = await table.findFirst({ where });
      if (!row)
        throw new ProdDomainError(404, 'ENTITY_NOT_FOUND', 'Entity not found');
      await this.verify(tx, [row]);
      if (change && row.version !== change.expectedVersion)
        throw new ProdDomainError(
          409,
          'VERSION_CONFLICT',
          'Stale entity version'
        );
      const version = row.version + 1;
      const status = change ? change.status : 'DELETED';
      const payload = change ? change.payload : row.payload_json;
      const result = await table.updateMany({
        where: { ...where, version: row.version },
        data: {
          version,
          status,
          payload_json: payload,
          audit_checksum: computeAuditHmac(
            this.featureId,
            tenantId,
            id,
            version,
            status,
            payload,
            row.audit_checksum
          ),
          ...(change
            ? {
                degraded_fallback: change.degradedFallback,
                latency_ms: change.latencyMs,
              }
            : { deleted_at: new Date() }),
        },
      });
      if (result.count !== 1)
        throw new ProdDomainError(
          409,
          'VERSION_CONFLICT',
          'Concurrent modification'
        );
      const saved = await table.findFirst({
        where: { tenant_id: tenantId, id, version },
      });
      if (!saved)
        throw new ProdDomainError(
          409,
          'VERSION_CONFLICT',
          'Missing committed version'
        );
      if (!change) await removeChildren?.(tx);
      await this.append(tx, saved, row.audit_checksum);
      return {
        record: rowToRecord<TPayload>(saved),
        quotaConsumed: change ? 0 : await this.consumed(tx, tenantId),
      };
    });
  }
  public async deleteEntity(
    tenantId: string,
    id: string,
    removeChildren?: (tx: Prisma.TransactionClient) => Promise<void>
  ) {
    const { quotaConsumed } = await this.transition(
      tenantId,
      id,
      undefined,
      removeChildren
    );
    return { deleted: true, quotaConsumed };
  }
}
