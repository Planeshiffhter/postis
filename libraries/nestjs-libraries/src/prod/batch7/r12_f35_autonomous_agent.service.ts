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

export interface PlanStepEdge {
  fromStep: string;
  toStep: string;
}

export interface AutonomousAgentRunPayload {
  contractVersion: 'internal.core.v1';
  ownerId: 'R12';
  goalSummary: string;
  maxSteps: number;
  planSteps: string[];
  planEdges: PlanStepEdge[];
  acyclicPlanVerified: boolean;
  sandboxSpinUpMs: number;
  withinSpinUpSla: boolean;
  planDigestSha256: string;
  createdByActorId: string;
}

export interface CreateAutonomousAgentRunInput {
  idempotencyKey: string;
  goalSummary: string;
  maxSteps: number;
  planSteps: string[];
  planEdges: PlanStepEdge[];
  sandboxSpinUpMs?: number;
}

export interface UpdateAutonomousAgentRunInput {
  expectedVersion: number;
  status: 'PLANNED' | 'EXECUTING' | 'COMPLETED' | 'ABORTED';
}

export function hasPlanCycle(steps: string[], edges: PlanStepEdge[]): boolean {
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const s of steps) {
    inDegree.set(s, 0);
    adj.set(s, []);
  }
  for (const e of edges) {
    if (!inDegree.has(e.fromStep)) {
      inDegree.set(e.fromStep, 0);
      adj.set(e.fromStep, []);
    }
    if (!inDegree.has(e.toStep)) {
      inDegree.set(e.toStep, 0);
      adj.set(e.toStep, []);
    }
    adj.get(e.fromStep)!.push(e.toStep);
    inDegree.set(e.toStep, (inDegree.get(e.toStep) ?? 0) + 1);
  }
  const q: string[] = [];
  for (const [node, deg] of inDegree.entries()) {
    if (deg === 0) q.push(node);
  }
  let visited = 0;
  while (q.length > 0) {
    const curr = q.shift()!;
    visited += 1;
    for (const nxt of adj.get(curr) ?? []) {
      const nextDeg = (inDegree.get(nxt) ?? 1) - 1;
      inDegree.set(nxt, nextDeg);
      if (nextDeg === 0) q.push(nxt);
    }
  }
  return visited < inDegree.size;
}

@Injectable()
export class R12F35AutonomousAgentService {
  private readonly repo: PostisPrismaEntityRepository<AutonomousAgentRunPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch7PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<AutonomousAgentRunPayload>(
      'R12-F35',
      'com.meridian.r12.self_optimizing_autonomous_domain_agent_v2.v1',
      () => db.postisAutonomousAgentRunsF35,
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

  public async createRun(
    tenantId: string,
    actorId: string,
    input: CreateAutonomousAgentRunInput
  ): Promise<ProdEntityRecord<AutonomousAgentRunPayload>> {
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
        'AUTONOMOUS_AGENT_DEGRADED_FAIL_CLOSED',
        'Autonomous agent execution is paused while guardrails are degraded'
      );
    }

    if (input.maxSteps > 25) {
      throw new ProdDomainError(
        400,
        'AGENT_MAX_STEPS_EXCEEDED',
        'Bounded ReAct state graph cannot exceed 25 steps'
      );
    }

    if (hasPlanCycle(input.planSteps, input.planEdges)) {
      throw new ProdDomainError(
        400,
        'AGENT_PLAN_CYCLE_DETECTED',
        'Autonomous agent plan graph contains a cycle under Kahn DAG validation'
      );
    }

    const measuredMs = Math.max(1, Math.round(performance.now() - start));
    const sandboxSpinUpMs = input.sandboxSpinUpMs ?? measuredMs;
    const planDigestSha256 = createHash('sha256')
      .update(
        `${tenantId}|${input.goalSummary}|${JSON.stringify(
          input.planSteps
        )}|${JSON.stringify(input.planEdges)}`
      )
      .digest('hex');

    const payload: AutonomousAgentRunPayload = {
      contractVersion: 'internal.core.v1',
      ownerId: 'R12',
      goalSummary: input.goalSummary,
      maxSteps: input.maxSteps,
      planSteps: input.planSteps,
      planEdges: input.planEdges,
      acyclicPlanVerified: true,
      sandboxSpinUpMs,
      withinSpinUpSla: sandboxSpinUpMs < 1500,
      planDigestSha256,
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: 'PLANNED',
        payload,
        degradedFallback: false,
        latencyMs: measuredMs,
      });
      return res.record;
    } catch (err) {
      this.circuitBreaker.recordFailure(tenantId);
      throw err;
    }
  }

  public async listRuns(
    tenantId: string
  ): Promise<ProdEntityRecord<AutonomousAgentRunPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getRun(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<AutonomousAgentRunPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'AGENT_RUN_NOT_FOUND',
        `Autonomous agent run "${id}" not found`
      );
    }
    if (
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F35',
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

  public async updateRun(
    tenantId: string,
    id: string,
    input: UpdateAutonomousAgentRunInput
  ): Promise<ProdEntityRecord<AutonomousAgentRunPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.getRun(tenantId, id);
    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: existing.payload,
      degradedFallback: false,
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
    });
  }

  public async deleteRun(
    tenantId: string,
    id: string
  ): Promise<{ deleted: boolean; quotaConsumed: number }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.deleteEntity(tenantId, id);
  }

  public async streamProgress(tenantId: string, id: string): Promise<string> {
    const rec = await this.getRun(tenantId, id);
    return formatSseEvent('autonomous.agent.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      goalSummary: rec.payload.goalSummary,
      withinSpinUpSla: rec.payload.withinSpinUpSla,
      status: rec.status,
      version: rec.version,
      cloudEventType:
        'com.meridian.r12.self_optimizing_autonomous_domain_agent_v2.v1',
      checksum: rec.auditChecksum,
    });
  }
}
