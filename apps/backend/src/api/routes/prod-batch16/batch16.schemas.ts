import { z } from 'zod';

export const createBestTimeMlSchema = z.object({
  idempotencyKey: z.string().min(1).max(128),
  accountHandle: z.string().min(2).max(128),
  platform: z.enum(['linkedin', 'x', 'instagram', 'youtube', 'threads']),
  modelEngine: z.enum(['LightGBM', 'Chronos-2']).optional(),
  trainingTenantScope: z.string().min(1).max(128),
  historicalPostCount: z.number().int().nonnegative(),
  predictedSlotAccuracy: z.number().min(0).max(1),
});

export const updateBestTimeMlSchema = z.object({
  expectedVersion: z.number().int().positive(),
  status: z.enum([
    'SLOT_PREDICTED',
    'COLD_START_PRIOR',
    'RETRAINING_QUEUED',
    'ARCHIVED',
  ]),
});

export const createTauriOfflineSyncSchema = z.object({
  idempotencyKey: z.string().min(1).max(128),
  deviceId: z.string().min(2).max(128),
  draftTitle: z.string().min(1).max(200),
  draftBody: z.string().min(1).max(10000),
  lamportClock: z.number().int().nonnegative(),
  remoteClock: z.number().int().nonnegative().optional(),
  offlineMode: z.boolean().optional(),
  osTrayReady: z.boolean().optional(),
});

export const updateTauriOfflineSyncSchema = z.object({
  expectedVersion: z.number().int().positive(),
  status: z.enum([
    'SYNCED_ONLINE',
    'QUEUED_OFFLINE_ENCRYPTED',
    'CONFLICT_CRDT_MERGED',
    'ARCHIVED',
  ]),
});

export const createMeridianRevosSchema = z.object({
  idempotencyKey: z.string().min(1).max(128),
  eventType: z.string().min(5).max(128),
  r22SsoVerified: z.boolean(),
  connectedPartners: z
    .array(z.enum(['R20', 'R21', 'R22', 'R26', 'R29']))
    .min(1),
  offlinePartners: z
    .array(z.enum(['R20', 'R21', 'R22', 'R26', 'R29']))
    .optional(),
});

export const updateMeridianRevosSchema = z.object({
  expectedVersion: z.number().int().positive(),
  status: z.enum([
    'SUITE_SYNCED',
    'DEGRADED_LOCAL_QUEUE',
    'PARTNER_RECONCILED',
    'ARCHIVED',
  ]),
});

export const createOpenWeightRegistrySchema = z.object({
  idempotencyKey: z.string().min(1).max(128),
  modelName: z.string().min(2).max(128),
  weightLicense: z.string().min(2).max(64),
  modality: z.string().min(2).max(64),
  vramGb: z.number().nonnegative(),
  monthlyRequests: z.number().int().nonnegative(),
  costPer1kReqUsd: z.number().nonnegative(),
});

export const updateOpenWeightRegistrySchema = z.object({
  expectedVersion: z.number().int().positive(),
  status: z.enum(['APPROVED_COMMERCIAL', 'BENCHMARK_ACTIVE', 'DEPRECATED']),
});

export const createAutonomousNlExecSchema = z.object({
  idempotencyKey: z.string().min(1).max(128),
  postSlotId: z.string().min(1).max(128),
  naturalLanguageBrief: z.string().min(5).max(4000),
  mcpTools: z
    .array(
      z.enum([
        'clip_video_ffmpeg',
        'generate_channel_variants',
        'schedule_publish_queue',
        'fetch_engagement_metrics',
        'bind_attribution_links',
      ])
    )
    .min(1),
  maxPostsPerDay: z.number().int().positive().max(200),
  requestedPostCount: z.number().int().positive(),
  brandPolicyLintPassed: z.boolean(),
  hitlApproved: z.boolean().optional(),
});

export const updateAutonomousNlExecSchema = z.object({
  expectedVersion: z.number().int().positive(),
  status: z.enum([
    'HITL_PREVIEW_PENDING',
    'APPROVED_QUEUED',
    'PAUSED',
    'CANCELLED',
  ]),
});
