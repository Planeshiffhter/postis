import { z } from 'zod';

export const createEvergreenRecycleSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  sourcePostId: z.string().min(2).max(128),
  contentText: z.string().min(5).max(5000),
  cooldownDays: z.number().int().min(1).max(365),
  r38FreshRewriteApplied: z.boolean(),
});

export const updateEvergreenRecycleSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['SCHEDULED', 'RECYCLED', 'COOLDOWN_HOLD']),
  cooldownDays: z.number().int().min(1).max(365).optional(),
});

export const createClaimTruthSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  corpusId: z.string().min(2).max(128),
  draftText: z.string().min(5).max(8000),
  unverifiedClaimsCount: z.number().int().min(0).max(100),
  r24RagLatencyMs: z.number().int().min(0).max(5000),
  manualEditRatePct: z.number().min(0).max(100).optional(),
});

export const updateClaimTruthSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['VERIFIED', 'PUBLISHED', 'FLAGGED']),
  manualEditRatePct: z.number().min(0).max(100).optional(),
});

export const createCrdtCalendarSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  calendarRoomId: z.string().min(2).max(128),
  r22WorkspaceAcl: z.string().min(3).max(256),
  lamportClock: z.number().int().min(1).max(1_000_000_000),
  cursorSyncLatencyMs: z.number().int().min(0).max(10000),
  offlineMerged: z.boolean().optional(),
});

export const updateCrdtCalendarSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['SYNCED', 'MERGED_OFFLINE', 'LOCKED']),
  lamportClock: z.number().int().min(1).max(1_000_000_000),
  offlineMerged: z.boolean().optional(),
});

export const createPaidBoostSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  postId: z.string().min(2).max(128),
  adNetwork: z.enum(['meta', 'linkedin']),
  engagementRatePct: z.number().min(0).max(100),
  requestedDailySpendUsd: z.number().min(1).max(1_000_000),
  hardDailyCapUsd: z.number().min(1).max(1_000_000),
});

export const updatePaidBoostSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['ARMED', 'BOOSTED', 'PAUSED_CAP']),
  requestedDailySpendUsd: z.number().min(1).max(1_000_000).optional(),
});

export const createCompetitorSovSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  brandName: z.string().min(2).max(128),
  rivalHandles: z.array(z.string().min(1).max(128)).min(1).max(100),
  publicDataOnly: z.boolean(),
  scrapeBlocked: z.boolean().optional(),
  shareOfVoicePct: z.number().min(0).max(100),
});

export const updateCompetitorSovSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['TRACKING', 'OFFICIAL_API_FALLBACK', 'PAUSED']),
  shareOfVoicePct: z.number().min(0).max(100).optional(),
});
