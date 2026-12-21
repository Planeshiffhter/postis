import { Injectable } from '@nestjs/common';
import { createHmac } from 'crypto';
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

export interface WorkflowDagStep {
  id: string;
  dependsOn: string[];
}

export interface WorkflowBridgeOutboxPayload {
  contractVersion: 'contracts.workflow.cloudevents.v1';
  ownerId: 'OWN-05';
  workflowName: string;
  targetWebhookUrl: string;
  eventType: string;
  workflowSteps: WorkflowDagStep[];
  topologicalOrder: string[];
  webhookSignatureHex: string;
  retryCount: number;
  withinEnqueueSla: boolean;
  createdByActorId: string;
}

export interface CreateWorkflowOutboxInput {
  idempotencyKey: string;
  workflowName: string;
  targetWebhookUrl: string;
  eventType: string;
  workflowSteps: WorkflowDagStep[];
}

export interface UpdateWorkflowOutboxInput {
  expectedVersion: number;
  status: 'QUEUED' | 'DISPATCHED' | 'DEAD_LETTERED';
  incrementRetry?: boolean;
}

/**
 * Kahn's algorithm for deterministic DAG topological sort & cycle detection.
 */
export function validateWorkflowDag(steps: WorkflowDagStep[]): string[] {
  const stepMap = new Map<string, WorkflowDagStep>();
  for (const step of steps) {
    if (stepMap.has(step.id)) {
      throw new ProdDomainError(
        400,
        'DAG_DUPLICATE_STEP',
        `Duplicate workflow step ID: ${step.id}`
      );
    }
    stepMap.set(step.id, step);
  }

  const inDegree = new Map<string, number>();
  const adjacency = new Map<string, string[]>();
  for (const step of steps) {
    inDegree.set(step.id, 0);
    adjacency.set(step.id, []);
  }

  for (const step of steps) {
    for (const dep of step.dependsOn) {
      if (!stepMap.has(dep)) {
        throw new ProdDomainError(
          400,
          'DAG_UNKNOWN_DEPENDENCY',
          `Workflow step "${step.id}" depends on unknown step "${dep}"`
        );
      }
      adjacency.get(dep)!.push(step.id);
      inDegree.set(step.id, (inDegree.get(step.id) ?? 0) + 1);
    }
  }

  const queue: string[] = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) {
      queue.push(id);
    }
  }

  const order: string[] = [];
  while (queue.length > 0) {
    const current = queue.shift()!;
    order.push(current);
    for (const next of adjacency.get(current) ?? []) {
      const nextDeg = (inDegree.get(next) ?? 1) - 1;
      inDegree.set(next, nextDeg);
      if (nextDeg === 0) {
        queue.push(next);
      }
    }
  }

  if (order.length !== steps.length) {
    throw new ProdDomainError(
      400,
      'DAG_CYCLE_DETECTED',
      'Workflow steps contain a dependency cycle'
    );
  }

  return order;
}

@Injectable()
export class R12F13WorkflowBridgeService {
  private readonly repo: PostisPrismaEntityRepository<WorkflowBridgeOutboxPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch3PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<WorkflowBridgeOutboxPayload>(
      'R12-F13',
      'com.meridian.r12.r03_cloudevents_durable_workflow_bridge.v1',
      () => db.postisCloudeventsOutboxF13,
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

  public async enqueueWorkflowEvent(
    tenantId: string,
    actorId: string,
    input: CreateWorkflowOutboxInput
  ): Promise<ProdEntityRecord<WorkflowBridgeOutboxPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const startedAt = performance.now();

    const topologicalOrder = validateWorkflowDag(input.workflowSteps);
    const secret = getValidatedAuditSecret();
    const webhookSignatureHex = createHmac('sha256', secret)
      .update(
        JSON.stringify({
          tenantId,
          workflowName: input.workflowName,
          eventType: input.eventType,
          topologicalOrder,
        })
      )
      .digest('hex');

    const degraded = this.isTenantDegraded(tenantId);
    const enqueueMs = Math.max(0, Math.round(performance.now() - startedAt));

    const payload: WorkflowBridgeOutboxPayload = {
      contractVersion: 'contracts.workflow.cloudevents.v1',
      ownerId: 'OWN-05',
      workflowName: input.workflowName,
      targetWebhookUrl: input.targetWebhookUrl,
      eventType: input.eventType,
      workflowSteps: input.workflowSteps,
      topologicalOrder,
      webhookSignatureHex,
      retryCount: 0,
      withinEnqueueSla: enqueueMs < 50,
      createdByActorId: actorId,
    };

    const res = await this.repo.createIdempotent({
      tenantId,
      idempotencyKey: input.idempotencyKey,
      status: degraded ? 'DEGRADED_HELD' : 'QUEUED',
      payload,
      degradedFallback: degraded,
      latencyMs: enqueueMs,
      quotaCost: 1,
    });
    return res.record;
  }

  public async listOutboxEvents(
    tenantId: string
  ): Promise<ProdEntityRecord<WorkflowBridgeOutboxPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getOutboxEvent(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<WorkflowBridgeOutboxPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'WORKFLOW_OUTBOX_NOT_FOUND',
        `Record "${id}" not found`
      );
    }
    return rec;
  }

  public async updateOutboxEvent(
    tenantId: string,
    id: string,
    input: UpdateWorkflowOutboxInput
  ): Promise<ProdEntityRecord<WorkflowBridgeOutboxPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const startedAt = performance.now();
    const existing = await this.repo.getById(tenantId, id);
    if (!existing) {
      throw new ProdDomainError(
        404,
        'WORKFLOW_OUTBOX_NOT_FOUND',
        `Record "${id}" not found`
      );
    }
    if (
      existing.version === 1 &&
      !verifyAuditHmac(
        existing.auditChecksum,
        'R12-F13',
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

    const nextPayload: WorkflowBridgeOutboxPayload = {
      ...existing.payload,
      retryCount: input.incrementRetry
        ? existing.payload.retryCount + 1
        : existing.payload.retryCount,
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

  public async deleteOutboxEvent(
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
        'WORKFLOW_OUTBOX_NOT_FOUND',
        `Record "${id}" not found`
      );
    }
    return formatSseEvent('workflow.outbox.progress', {
      id: record.id,
      tenantId: record.tenantId,
      workflowName: record.payload.workflowName,
      status: record.status,
      retryCount: record.payload.retryCount,
      version: record.version,
      cloudEventType:
        'com.meridian.r12.r03_cloudevents_durable_workflow_bridge.v1',
      checksum: record.auditChecksum,
    });
  }
}
