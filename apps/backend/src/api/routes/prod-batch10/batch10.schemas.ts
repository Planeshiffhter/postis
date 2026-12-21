import { z } from 'zod';

export const createSupportEscalationSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  socialThreadId: z.string().min(2).max(128),
  senderHandle: z.string().min(2).max(128),
  triageCategory: z.enum(['billing', 'bug', 'outage', 'general']),
  containsPii: z.boolean(),
  r22PiiScopeApproved: z.boolean(),
  messagePreview: z.string().min(3).max(2000),
});

export const updateSupportEscalationSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['ESCALATED', 'LINKED_R21', 'RESOLVED']),
  r21TicketRef: z.string().min(3).max(64).optional(),
});

export const createRateLimitOrchestrationSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  provider: z.enum(['x', 'linkedin', 'instagram', 'threads', 'youtube']),
  priorityTier: z.enum(['P0_LAUNCH', 'P1_SCHEDULED', 'P2_BACKFILL']),
  rawProviderToken: z.string().min(8).max(512),
  backoffAttempt: z.number().int().min(0).max(10),
  observedDropRatePct: z.number().min(0).max(100),
});

export const updateRateLimitOrchestrationSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['SCHEDULED', 'JITTER_QUEUED', 'DISPATCHED']),
  backoffAttempt: z.number().int().min(0).max(10).optional(),
});

export const createExecGhostwritingSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  execProfileHandle: z.string().min(2).max(128),
  authMode: z.enum(['ZERO_PASSWORD_OAUTH', 'PASSWORD_LEGACY']),
  r22DelegateTuple: z.string().min(3).max(256),
  r38VoiceMatchScore: z.number().min(0).max(1),
  tokenExpiryDaysRemaining: z.number().int().min(0).max(365),
});

export const updateExecGhostwritingSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['DRAFT_PENDING_EXEC', 'EXEC_APPROVED', 'PUBLISHED']),
  execApproved: z.boolean().optional(),
});

export const createThreadCompilationSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  platform: z.enum(['x', 'threads', 'linkedin', 'bluesky']),
  sourceText: z.string().min(1).max(20000),
  chainedDelayMsPerSegment: z.number().int().min(100).max(60000).optional(),
});

export const updateThreadCompilationSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['COMPILED', 'QUEUED_BULLMQ', 'PUBLISHED']),
  chainedDelayMsPerSegment: z.number().int().min(100).max(60000).optional(),
});

export const createFirstCommentLinkSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  platform: z.enum(['linkedin', 'instagram', 'x', 'threads']),
  parentPostId: z.string().min(2).max(128),
  targetUrl: z.string().min(8).max(2048),
  commentBlocked: z.boolean().optional(),
});

export const updateFirstCommentLinkSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['ARMED', 'COMMENT_POSTED', 'BIO_LINK_FALLBACK']),
  commentBlocked: z.boolean().optional(),
});
