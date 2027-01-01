import { z } from 'zod';

export const CreateTelemetrySloSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  serviceName: z.string().min(1).max(120),
  traceId: z.string().min(4).max(128),
  spanName: z.string().min(1).max(120),
  latencyMs: z.number().min(0).max(600_000),
  latencyThresholdMs: z.number().min(1).max(600_000).optional(),
  hasError: z.boolean(),
  errorCode: z.string().max(80).optional(),
  costUsd: z.number().min(0).max(10_000),
  costAnomalyThresholdUsd: z.number().min(0.01).max(10_000).optional(),
  cpuOverheadPct: z.number().min(0).max(100),
  headSampleRate: z.number().min(0).max(1).optional(),
  usageUnits: z.number().min(1).max(100_000),
});

export const UpdateTelemetrySloSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['RECORDED', 'ALERTED', 'ACKNOWLEDGED']),
  errorCode: z.string().max(80).optional(),
});

export const CreateMcpToolInvocationSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  toolName: z.string().min(1).max(120),
  capabilityScope: z.string().min(1).max(120),
  capabilityToken: z.string().min(16).max(256),
  riskLevel: z.enum(['READ_ONLY', 'MUTATING', 'DESTRUCTIVE']),
  requiresHumanApproval: z.boolean().optional(),
  toolSchema: z.object({
    required: z.array(z.string().min(1)),
    properties: z.record(
      z.string(),
      z.enum(['string', 'number', 'boolean', 'object', 'array'])
    ),
    additionalProperties: z.boolean().optional(),
  }),
  arguments: z.record(z.string(), z.unknown()),
});

export const UpdateMcpToolInvocationSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['APPROVED', 'EXECUTED', 'REJECTED']),
});

export const CreateWorkflowOutboxSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  workflowName: z.string().min(1).max(120),
  targetWebhookUrl: z.string().url(),
  eventType: z.string().min(3).max(160),
  workflowSteps: z
    .array(
      z.object({
        id: z.string().min(1).max(80),
        dependsOn: z.array(z.string().min(1).max(80)),
      })
    )
    .min(1)
    .max(50),
});

export const UpdateWorkflowOutboxSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['QUEUED', 'DISPATCHED', 'DEAD_LETTERED']),
  incrementRetry: z.boolean().optional(),
});

export const CreateHybridSearchCheckpointSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  indexName: z.string().min(1).max(120),
  query: z.string().min(1).max(500),
  queryEmbedding: z.array(z.number()).min(1).max(64),
  checkpointCursor: z.string().min(1).max(128),
  documents: z
    .array(
      z.object({
        docId: z.string().min(1).max(120),
        text: z.string().min(1).max(4000),
        embedding: z.array(z.number()).min(1).max(64),
      })
    )
    .min(1)
    .max(100),
  topK: z.number().int().min(1).max(50).optional(),
});

export const UpdateHybridSearchCheckpointSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['SYNCED', 'REINDEXING', 'PAUSED']),
  checkpointCursor: z.string().min(1).max(128).optional(),
});

export const CreateCiQualitySnapshotSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  pipelineRunId: z.string().min(1).max(120),
  branchName: z.string().min(1).max(120),
  baselineSchemaHash: z.string().min(8).max(128),
  currentOpenApiSchema: z.string().min(2).max(20_000),
  idorFuzzCasesRun: z.number().int().min(1).max(100_000),
  idorViolations: z.number().int().min(0).max(10_000),
  loadP95Ms: z.number().min(0).max(600_000),
  pipelineRuntimeMs: z.number().min(0).max(3_600_000),
});

export const UpdateCiQualitySnapshotSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['PASSED', 'FAILED', 'DRIFT_DETECTED', 'WAIVED']),
});
