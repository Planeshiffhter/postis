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
import { Batch9PrismaClientLike } from './r12_f41_agency_portal.service';

export interface ComplianceStageNode {
  stageId: string;
  spicedbTuple: string;
  dependsOn: string[];
  approved: boolean;
}

export interface ComplianceApprovalPayload {
  contractVersion: 'internal.r22_compliance.v1';
  ownerId: 'R12';
  crossRepoRefs: ['R22', 'R03', 'R38'];
  regime: 'FINRA' | 'FDA' | 'SEC' | 'BRAND_LEGAL';
  stages: ComplianceStageNode[];
  topologicalOrder: string[];
  r38LintScore: number;
  r03SlaNudgeHours: number;
  allGatesEnforced: boolean;
  createdByActorId: string;
}

export interface CreateComplianceGateInput {
  idempotencyKey: string;
  regime: 'FINRA' | 'FDA' | 'SEC' | 'BRAND_LEGAL';
  stages: ComplianceStageNode[];
  r38LintScore: number;
  r03SlaNudgeHours?: number;
}

export interface UpdateComplianceGateInput {
  expectedVersion: number;
  status: 'PENDING_REVIEW' | 'PUBLISHED' | 'REJECTED';
  approvedStageIds?: string[];
}

export function validateComplianceDagKahn(
  stages: ComplianceStageNode[]
): string[] {
  const idSet = new Set(stages.map((s) => s.stageId));
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();

  for (const s of stages) {
    inDegree.set(s.stageId, 0);
    adj.set(s.stageId, []);
  }

  for (const s of stages) {
    for (const dep of s.dependsOn) {
      if (!idSet.has(dep)) {
        throw new ProdDomainError(
          400,
          'UNKNOWN_STAGE_DEPENDENCY',
          `Stage "${s.stageId}" references unknown dependency "${dep}"`
        );
      }
      adj.get(dep)!.push(s.stageId);
      inDegree.set(s.stageId, (inDegree.get(s.stageId) ?? 0) + 1);
    }
  }

  const queue: string[] = [];
  for (const [node, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(node);
  }

  const order: string[] = [];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    order.push(curr);
    for (const next of adj.get(curr) ?? []) {
      const nextDeg = (inDegree.get(next) ?? 1) - 1;
      inDegree.set(next, nextDeg);
      if (nextDeg === 0) queue.push(next);
    }
  }

  if (order.length !== stages.length) {
    throw new ProdDomainError(
      400,
      'POLICY_DAG_CYCLE_DETECTED',
      'Compliance approval policy DAG contains a cycle'
    );
  }

  return order;
}

@Injectable()
export class R12F42ComplianceApprovalService {
  private readonly repo: PostisPrismaEntityRepository<ComplianceApprovalPayload>;
  private readonly degradedTenants = new Set<string>();
  public readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
  public readonly rateLimiter = new TenantRateLimiter(120, 2);

  constructor(prisma: PrismaService) {
    const db = prisma as unknown as Batch9PrismaClientLike;
    this.repo = new PostisPrismaEntityRepository<ComplianceApprovalPayload>(
      'R12-F42',
      'com.meridian.r12.multi_stage_r22_compliance_approvals.v1',
      () => db.postisComplianceApprovalGatesF42,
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

  public async createGate(
    tenantId: string,
    actorId: string,
    input: CreateComplianceGateInput
  ): Promise<ProdEntityRecord<ComplianceApprovalPayload>> {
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
        'COMPLIANCE_GATE_DEGRADED_FAIL_CLOSED',
        'Regulated compliance gates fail closed while degraded'
      );
    }

    if (input.r38LintScore < 0.8) {
      throw new ProdDomainError(
        400,
        'R38_COMPLIANCE_LINT_FAILED',
        `R38 compliance lint score ${input.r38LintScore} is below required 0.80 threshold`
      );
    }

    const topologicalOrder = validateComplianceDagKahn(input.stages);
    const allGatesEnforced = input.stages.every((s) => s.approved);
    const latencyMs = Math.max(1, Math.round(performance.now() - start));

    const payload: ComplianceApprovalPayload = {
      contractVersion: 'internal.r22_compliance.v1',
      ownerId: 'R12',
      crossRepoRefs: ['R22', 'R03', 'R38'],
      regime: input.regime,
      stages: input.stages,
      topologicalOrder,
      r38LintScore: input.r38LintScore,
      r03SlaNudgeHours: input.r03SlaNudgeHours ?? 24,
      allGatesEnforced,
      createdByActorId: actorId,
    };

    try {
      const res = await this.repo.createIdempotent({
        tenantId,
        quotaCost: 1,
        idempotencyKey: input.idempotencyKey,
        status: allGatesEnforced ? 'PUBLISHED' : 'PENDING_REVIEW',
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

  public async listGates(
    tenantId: string
  ): Promise<ProdEntityRecord<ComplianceApprovalPayload>[]> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    return this.repo.listByTenant(tenantId);
  }

  public async getGate(
    tenantId: string,
    id: string
  ): Promise<ProdEntityRecord<ComplianceApprovalPayload>> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const rec = await this.repo.getById(tenantId, id);
    if (!rec) {
      throw new ProdDomainError(
        404,
        'COMPLIANCE_GATE_NOT_FOUND',
        `Compliance approval gate "${id}" not found`
      );
    }
    if (
      rec.version === 1 &&
      !verifyAuditHmac(
        rec.auditChecksum,
        'R12-F42',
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

  public async updateGate(
    tenantId: string,
    id: string,
    input: UpdateComplianceGateInput
  ): Promise<ProdEntityRecord<ComplianceApprovalPayload>> {
    const start = performance.now();
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    const existing = await this.getGate(tenantId, id);
    const approvedSet = new Set(input.approvedStageIds ?? []);
    const updatedStages = existing.payload.stages.map((s) => ({
      ...s,
      approved: s.approved || approvedSet.has(s.stageId),
    }));
    const allGatesEnforced = updatedStages.every((s) => s.approved);

    if (input.status === 'PUBLISHED' && !allGatesEnforced) {
      throw new ProdDomainError(
        409,
        'PRE_PUBLISH_COMPLIANCE_GATE_UNMET',
        'Cannot publish until 100% of FINRA/FDA compliance stages are approved'
      );
    }

    return this.repo.updateOptimistic({
      tenantId,
      id,
      expectedVersion: input.expectedVersion,
      status: input.status,
      payload: {
        ...existing.payload,
        stages: updatedStages,
        allGatesEnforced,
      },
      degradedFallback: false,
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
    });
  }

  public async deleteGate(
    tenantId: string,
    id: string
  ): Promise<{ deleted: true; id: string }> {
    this.rateLimiter.consumeOrThrow(tenantId, 1);
    await this.repo.deleteEntity(tenantId, id);
    return { deleted: true, id };
  }

  public async streamGate(tenantId: string, id: string): Promise<string> {
    const rec = await this.getGate(tenantId, id);
    return formatSseEvent('compliance.approval.progress', {
      id: rec.id,
      tenantId: rec.tenantId,
      status: rec.status,
      regime: rec.payload.regime,
      allGatesEnforced: rec.payload.allGatesEnforced,
      topologicalOrder: rec.payload.topologicalOrder,
      version: rec.version,
    });
  }
}
