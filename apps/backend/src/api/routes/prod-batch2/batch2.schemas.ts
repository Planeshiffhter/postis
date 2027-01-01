import { z } from 'zod';

export const CreateBrandVoiceApprovalSchema = z.object({
  tenantId: z.string().min(1).optional(),
  idempotencyKey: z.string().trim().min(1, 'idempotencyKey is required'),
  brandName: z.string().trim().min(1, 'brandName is required').max(150),
  draftText: z.string().trim().min(1, 'draftText is required').max(10_000),
  preferredTerms: z.array(z.string().trim().min(1)).default([]),
  forbiddenTerms: z.array(z.string().trim().min(1)).default([]),
});

export const UpdateBrandVoiceApprovalSchema = z.object({
  tenantId: z.string().min(1).optional(),
  expectedVersion: z.number().int().positive(),
  status: z.enum(['PENDING_APPROVAL', 'APPROVED', 'REJECTED']),
  draftText: z.string().trim().min(1).max(10_000).optional(),
});

export const CreateAttributionUtmSchema = z.object({
  tenantId: z.string().min(1).optional(),
  idempotencyKey: z.string().trim().min(1, 'idempotencyKey is required'),
  destinationUrl: z.string().trim().min(1, 'destinationUrl is required'),
  utmSource: z.string().trim().min(1, 'utmSource is required').max(100),
  utmMedium: z.string().trim().min(1, 'utmMedium is required').max(100),
  utmCampaign: z.string().trim().min(1, 'utmCampaign is required').max(150),
  utmContent: z.string().trim().max(150).optional(),
  r29TargetEndpoint: z.string().trim().url().optional(),
});

export const UpdateAttributionUtmSchema = z.object({
  tenantId: z.string().min(1).optional(),
  expectedVersion: z.number().int().positive(),
  status: z.enum(['DISPATCHED', 'SYNCED_R29', 'DEGRADED_OUTBOX', 'FAILED']),
});

export const CreateCompetitorRadarSchema = z.object({
  tenantId: z.string().min(1).optional(),
  idempotencyKey: z.string().trim().min(1, 'idempotencyKey is required'),
  radarName: z.string().trim().min(1, 'radarName is required').max(150),
  abiVersion: z.string().trim().min(1).optional(),
  maxMemoryMb: z.number().int().positive().optional(),
  maxCpuMs: z.number().int().positive().optional(),
  signals: z
    .array(
      z.object({
        handle: z.string().trim().min(1),
        postsLast7d: z.number().int().min(0),
        avgEngagementRate: z.number().min(0).max(100),
      })
    )
    .min(1, 'At least one competitor signal is required'),
});

export const UpdateCompetitorRadarSchema = z.object({
  tenantId: z.string().min(1).optional(),
  expectedVersion: z.number().int().positive(),
  status: z.enum(['ACTIVE', 'PAUSED', 'ARCHIVED']),
});

export const CreateRebacCheckSchema = z.object({
  tenantId: z.string().min(1).optional(),
  idempotencyKey: z.string().trim().min(1, 'idempotencyKey is required'),
  subject: z.string().trim().min(1, 'subject is required'),
  relation: z.enum(['read', 'write', 'approve', 'admin']),
  objectType: z.string().trim().min(1, 'objectType is required'),
  objectId: z.string().trim().min(1, 'objectId is required'),
  zedToken: z.string().trim().min(1).optional(),
});

export const UpdateRebacCheckSchema = z.object({
  tenantId: z.string().min(1).optional(),
  expectedVersion: z.number().int().positive(),
  status: z.enum(['VERIFIED', 'REPLAYED', 'REVOKED']),
});

export const CreateAiRouteSchema = z.object({
  tenantId: z.string().min(1).optional(),
  idempotencyKey: z.string().trim().min(1, 'idempotencyKey is required'),
  prompt: z.string().trim().min(1, 'prompt is required').max(32_000),
  preference: z.enum(['cost', 'latency', 'quality', 'balanced']).optional(),
  maxTokens: z.number().int().min(16).max(32_768).optional(),
});

export const UpdateAiRouteSchema = z.object({
  tenantId: z.string().min(1).optional(),
  expectedVersion: z.number().int().positive(),
  status: z.enum(['ROUTED', 'COMPLETED', 'BLOCKED_DLP']),
});
