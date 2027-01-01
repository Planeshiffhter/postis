import { z } from 'zod';

export const CreateSovereignReleaseSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  releaseTag: z.string().min(2).max(80),
  helmChartVersion: z.string().min(2).max(40),
  airGappedMode: z.boolean(),
  allowExternalEgress: z.boolean(),
  coldBootSeconds: z.number().min(1).max(600),
  manifestHmacSha256: z.string().min(16).max(256).optional(),
});

export const UpdateSovereignReleaseSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['RECONCILED', 'STAGED_OFFLINE', 'PROMOTED', 'ROLLED_BACK']),
});

export const CreatePluginExtensionSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  pluginSlug: z.string().min(2).max(120),
  pluginVersion: z.string().min(1).max(40),
  capabilities: z.array(z.string().min(1).max(80)).min(1).max(30),
  wasmSourceText: z.string().min(2).max(50_000),
  coldStartMs: z.number().min(0).max(5_000).optional(),
});

export const UpdatePluginExtensionSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['ACTIVE', 'SANDBOX_PAUSED', 'DISABLED']),
  capabilities: z.array(z.string().min(1).max(80)).min(1).max(30).optional(),
});

export const CreateI18nOverrideBundleSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  localeCode: z.string().min(2).max(24),
  regionalCompliancePack: z.enum(['GDPR', 'DPDP_IN', 'CCPA', 'LGPD', 'GLOBAL']),
  icuMessages: z.record(z.string(), z.string()),
  gzippedBytes: z.number().int().min(1).max(1_000_000),
});

export const UpdateI18nOverrideBundleSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['PUBLISHED', 'EN_US_FALLBACK', 'ARCHIVED']),
  gzippedBytes: z.number().int().min(1).max(1_000_000).optional(),
});

export const CreateMobileSyncCursorSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  deviceId: z.string().min(2).max(120),
  storageEngine: z.enum(['indexeddb', 'opfs']),
  syncCursor: z.number().int().min(0),
  queuedMutationsCount: z.number().int().min(0).max(100_000),
  lighthousePwaScore: z.number().min(0).max(100),
  pushSubscriptionEndpoint: z.string().min(8).max(300),
});

export const UpdateMobileSyncCursorSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['SYNCED', 'OFFLINE_QUEUE_ONLY', 'PROMOTED']),
  incomingCursor: z.number().int().min(0).optional(),
  queuedMutationsCount: z.number().int().min(0).max(100_000).optional(),
});

export const CreateAutonomousAgentRunSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  goalSummary: z.string().min(3).max(300),
  maxSteps: z.number().int().min(1).max(100),
  planSteps: z.array(z.string().min(1).max(120)).min(1).max(50),
  planEdges: z
    .array(
      z.object({
        fromStep: z.string().min(1).max(120),
        toStep: z.string().min(1).max(120),
      })
    )
    .max(200),
  sandboxSpinUpMs: z.number().min(0).max(60_000).optional(),
});

export const UpdateAutonomousAgentRunSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['PLANNED', 'EXECUTING', 'COMPLETED', 'ABORTED']),
});
