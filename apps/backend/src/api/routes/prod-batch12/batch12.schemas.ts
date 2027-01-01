import { z } from 'zod';

export const createWormArchiveSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  regulation: z.enum(['SEC_17A4', 'FINRA', 'HIPAA']),
  retentionYears: z.number().int().min(1).max(30),
  recordBatchId: z.string().min(2).max(128),
  parquetRollupEnabled: z.boolean().optional(),
});

export const updateWormArchiveSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['WORM_SEALED', 'PARQUET_ROLLED_UP']),
});

export const createInboxTriageSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  commentId: z.string().min(2).max(128),
  r38Intent: z.enum(['BUYER', 'VIP_SUPPORT', 'GENERAL', 'SPAM']),
  r26VipTag: z.boolean(),
  containsSlurOrSpam: z.boolean(),
  responseSlaSeconds: z.number().int().min(1).max(86400).optional(),
});

export const updateInboxTriageSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['PRIORITIZED', 'AUTO_HIDDEN', 'RESPONDED']),
});

export const createAbLabSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  experimentKey: z.string().min(2).max(128),
  variantACtrPct: z.number().min(0).max(100),
  variantBCtrPct: z.number().min(0).max(100),
  sampleSize: z.number().int().min(1).max(10_000_000),
});

export const updateAbLabSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['RUNNING', 'WINNER_DECLARED']),
  sampleSize: z.number().int().min(1).max(10_000_000).optional(),
  variantACtrPct: z.number().min(0).max(100).optional(),
  variantBCtrPct: z.number().min(0).max(100).optional(),
});

export const createCommunityLintSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  platform: z.enum(['reddit', 'bluesky']),
  communityId: z.string().min(2).max(128),
  violatesRule: z.boolean(),
  violationReason: z.string().min(3).max(500).optional(),
  ruleCacheAgeHours: z.number().min(0).max(720),
});

export const updateCommunityLintSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['CLEARED', 'REFRESH_QUEUED']),
  ruleCacheAgeHours: z.number().min(0).max(720).optional(),
});

export const createCulturalAdaptationSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  campaignKey: z.string().min(2).max(128),
  targetLocales: z.array(z.string().min(2).max(16)).min(1).max(700),
  idiomRiskScore: z.number().min(0).max(1),
  timezoneSlotCount: z.number().int().min(1).max(1000).optional(),
});

export const updateCulturalAdaptationSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['ADAPTED', 'NATIVE_REVIEW_REQUIRED', 'APPROVED']),
});
