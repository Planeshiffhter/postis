import { z } from 'zod';

export const CreateEdgePerfBenchmarkSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  routeKey: z.string().min(1).max(160),
  baselineP95Ms: z.number().min(1).max(600_000),
  optimizedP95Ms: z.number().min(0).max(600_000),
  singleflightCoalescedCount: z.number().int().min(0).max(10_000_000),
  cacheHitRatio: z.number().min(0).max(1),
});

export const UpdateEdgePerfBenchmarkSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['SLA_PASSED', 'SLA_BREACHED', 'PROMOTED']),
});

export const CreateCrdtSnapshotSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  documentId: z.string().min(1).max(120),
  stateVector: z.record(z.string(), z.number().int().min(0)),
  activeEditors: z.array(z.string().min(1).max(120)).min(1).max(50),
  encodedDeltaBase64: z.string().min(2).max(50_000),
});

export const UpdateCrdtSnapshotSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['SYNCED', 'COMPACTED', 'LOCKED']),
  incomingStateVector: z.record(z.string(), z.number().int().min(0)).optional(),
  activeEditors: z.array(z.string().min(1).max(120)).min(1).max(50).optional(),
});

export const CreateBiEmbedScheduleSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  dashboardId: z.string().min(1).max(120),
  scheduleCron: z.string().min(5).max(80),
  ttlSeconds: z.number().int().min(30).max(86_400),
  widgetRenderP95Ms: z.number().min(0).max(60_000).optional(),
});

export const UpdateBiEmbedScheduleSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['ACTIVE', 'PAUSED', 'REVOKED']),
  scheduleCron: z.string().min(5).max(80).optional(),
});

export const CreatePdfExportJobSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  templateName: z.string().min(1).max(120),
  brandTitle: z.string().min(1).max(160),
  htmlTemplateBody: z.string().min(2).max(50_000),
  pageCount: z.number().int().min(1).max(500),
  renderDurationMs: z.number().min(0).max(60_000).optional(),
});

export const UpdatePdfExportJobSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['RENDERED', 'QUEUED_DEGRADED', 'DELIVERED', 'FAILED']),
});

export const CreateFeatureFlagAssignmentSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  flagKey: z.string().min(1).max(120),
  subjectId: z.string().min(1).max(120),
  rolloutPercentage: z.number().int().min(0).max(100),
  killSwitchEnabled: z.boolean().optional(),
});

export const UpdateFeatureFlagAssignmentSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['EVALUATED', 'OVERRIDDEN', 'KILLED']),
  rolloutPercentage: z.number().int().min(0).max(100).optional(),
  killSwitchEnabled: z.boolean().optional(),
});
