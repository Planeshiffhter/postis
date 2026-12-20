import { Injectable } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';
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
import { Batch3PrismaClientLike } from './r12_f11_telemetry_slo.service';

export type McpSchemaPrimitive =
  | 'string'
  | 'number'
  | 'boolean'
  | 'object'
  | 'array';

export interface McpToolSchemaSpec {
  required: string[];
  properties: Record<string, McpSchemaPrimitive>;
  additionalProperties?: boolean;
}

export interface McpToolInvocationPayload {
  contractVersion: 'contracts.mcp.gateway.v1';
  ownerId: 'OWN-20';
  toolName: string;
  capabilityScope: string;
  riskLevel: 'READ_ONLY' | 'MUTATING' | 'DESTRUCTIVE';
  requiresHumanApproval: boolean;
  arguments: Record<string, unknown>;
  schemaValidated: boolean;
  capabilityVerified: boolean;
  policyProxyOverheadMs: number;
  withinProxySla: boolean;
  approverActorId?: string;
  createdByActorId: string;
}

export interface CreateMcpToolInvocationInput {
  idempotencyKey: string;
  toolName: string;
  capabilityScope: string;
  capabilityToken: string;
  riskLevel: 'READ_ONLY' | 'MUTATING' | 'DESTRUCTIVE';
  requiresHumanApproval?: boolean;
  toolSchema: McpToolSchemaSpec;
  arguments: Record<string, unknown>;
}

export interface UpdateMcpToolInvocationInput {
  expectedVersion: number;
  status: 'APPROVED' | 'EXECUTED' | 'REJECTED';
}

export function signMcpCapabilityToken(
  tenantId: string,
  toolName: string,
  capabilityScope: string
): string {
  const secret = getValidatedAuditSecret();
  return createHmac('sha256', secret)
    .update(`${tenantId}:${toolName}:${capabilityScope}`)
    .digest('hex');
}

function verifyMcpCapabilityToken(
  tenantId: string,
  toolName: string,
  capabilityScope: string,
  providedToken: string
): boolean {
  const expected = signMcpCapabilityToken(tenantId, toolName, capabilityScope);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(providedToken, 'utf8');
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

function validateAgainstMcpSchema(
  schema: McpToolSchemaSpec,
  args: Record<string, unknown>
): void {
  for (const reqKey of schema.required) {
    if (
      !(reqKey in args) ||
      args[reqKey] === undefined ||
      args[reqKey] === null
    ) {
      throw new ProdDomainError(
        400,
        'MCP_SCHEMA_REQUIRED_MISSING',
        `Missing required MCP argument: ${reqKey}`
      );
    }
  }
  const allowExtra = schema.additionalProperties ?? false;
  for (const [key, value] of Object.entries(args)) {
    const expectedType = schema.properties[key];
    if (!expectedType) {
      if (!allowExtra) {
        throw new ProdDomainError(
          400,
          'MCP_SCHEMA_UNKNOWN_PROPERTY',
          `Unknown MCP argument not permitted by schema: ${key}`
        );
      }
      continue;
    }
    const matches =
      expectedType === 'array'
        ? Array.isArray(value)
        : expectedType === 'object'
        ? typeof value === 'object' && value !== null && !Array.isArray(value)
        : typeof value === expectedType;
    if (!matches) {
      throw new ProdDomainError(
        400,
        'MCP_SCHEMA_TYPE_MISMATCH',
        `MCP argument "${key}" must be of type ${expectedType}`
      );
    }
  }
}

@Injectable()
export class R12F12McpGatewayService {
  private readonly repo: PostisPrismaEntityRepository<McpToolInvocationPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch3PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<McpToolInvocationPayload>(
      'R12-F12',
      'com.meridian.r12.typed_mcp_server_tool_schema_contract.v1',
      () => db.postisMcpToolInvocationsF12,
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

  public async invokeTool(
    tenantId: string,
    actorId: string,
    input: CreateMcpToolInvocationInput
  ): Promise<ProdEntityRecord<McpToolInvocationPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const startedAt = performance.now();

    if (this.isTenantDegraded(tenantId) && input.riskLevel !== 'READ_ONLY') {
      throw new ProdDomainError(
        503,
        'MCP_DEGRADED_FAIL_CLOSED',
        'Mutating or destructive MCP tool calls are blocked while tenant policy proxy is degraded'
      );
    }

    if (
      !verifyMcpCapabilityToken(
        tenantId,
        input.toolName,
        input.capabilityScope,
        input.capabilityToken
      )
    ) {
      throw new ProdDomainError(
        403,
        'MCP_CAPABILITY_DENIED',
        'Invalid or unauthorized R22 MCP capability token'
      );
    }

    validateAgainstMcpSchema(input.toolSchema, input.arguments);

    const requiresHumanApproval =
      input.requiresHumanApproval ?? input.riskLevel !== 'READ_ONLY';
    const status = requiresHumanApproval ? 'PENDING_APPROVAL' : 'EXECUTED';
    const policyProxyOverheadMs = Number(
      (performance.now() - startedAt).toFixed(2)
    );
    const withinProxySla = policyProxyOverheadMs < 8;

    const payload: McpToolInvocationPayload = {
      contractVersion: 'contracts.mcp.gateway.v1',
      ownerId: 'OWN-20',
      toolName: input.toolName,
      capabilityScope: input.capabilityScope,
      riskLevel: input.riskLevel,
      requiresHumanApproval,
      arguments: input.arguments,
      schemaValidated: true,
      capabilityVerified: true,
      policyProxyOverheadMs,
      withinProxySla,
      createdByActorId: actorId,
    };

    const res = await this.repo.createIdempotent({
      tenantId,
      idempotencyKey: input.idempotencyKey,
      status,
      payload,
      degradedFallback: this.isTenantDegraded(tenantId),
      latencyMs: Math.max(0, Math.round(policyProxyOverheadMs)),
      quotaCost: 1,
    });
    return res.record;
  }

  public async listInvocations(
    tenantId: string
  ): Promise<ProdEntityRecord<McpToolInvocationPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getInvocation(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<McpToolInvocationPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'MCP_INVOCATION_NOT_FOUND',
        `Record "${id}" not found`
      );
    }
    return rec;
  }

  public async transitionInvocation(
    tenantId: string,
    actorId: string,
    id: string,
    input: UpdateMcpToolInvocationInput
  ): Promise<ProdEntityRecord<McpToolInvocationPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const startedAt = performance.now();
    const existing = await this.repo.getById(tenantId, id);
    if (!existing) {
      throw new ProdDomainError(
        404,
        'MCP_INVOCATION_NOT_FOUND',
        `Record "${id}" not found`
      );
    }
    if (
      existing.version === 1 &&
      !verifyAuditHmac(
        existing.auditChecksum,
        'R12-F12',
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

    if (
      existing.status === 'PENDING_APPROVAL' &&
      input.status === 'EXECUTED' &&
      existing.payload.requiresHumanApproval
    ) {
      throw new ProdDomainError(
        409,
        'MCP_APPROVAL_REQUIRED_BEFORE_EXECUTION',
        'Tool invocation must be APPROVED before moving to EXECUTED'
      );
    }

    const nextPayload: McpToolInvocationPayload = {
      ...existing.payload,
      approverActorId: actorId,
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

  public async deleteInvocation(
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
        'MCP_INVOCATION_NOT_FOUND',
        `Record "${id}" not found`
      );
    }
    return formatSseEvent('mcp.invocation.progress', {
      id: record.id,
      tenantId: record.tenantId,
      toolName: record.payload.toolName,
      status: record.status,
      withinProxySla: record.payload.withinProxySla,
      version: record.version,
      cloudEventType:
        'com.meridian.r12.typed_mcp_server_tool_schema_contract.v1',
      checksum: record.auditChecksum,
    });
  }
}
