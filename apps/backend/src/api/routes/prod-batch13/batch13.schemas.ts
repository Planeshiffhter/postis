import { z } from 'zod';

export const createCrisisKillSwitchSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  workspaceKey: z.string().min(2).max(128),
  reason: z.string().min(3).max(500),
  r22ExecAuthorized: z.boolean(),
  inFlightJobsPreSendBlocked: z.number().int().min(0).max(1_000_000).optional(),
});

export const updateCrisisKillSwitchSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['FROZEN', 'FROZEN_DB_FALLBACK', 'RESUMED']),
});

export const createUgcRightsSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  creatorHandle: z.string().min(2).max(128),
  assetUrl: z.string().url().max(1024),
  r33EsignEnvelopeId: z.string().min(3).max(128),
  consentSigned: z.boolean(),
  daysPending: z.number().int().min(0).max(365),
});

export const updateUgcRightsSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['CLEARED', 'PENDING_DM', 'AUTO_EXPIRED', 'PUBLISHED_UGC']),
  consentSigned: z.boolean().optional(),
});

export const createExecClientReportSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  clientName: z.string().min(2).max(128),
  reportMonth: z.string().regex(/^\d{4}-\d{2}$/),
  outputFormat: z.enum(['PDF', 'SLIDES', 'BOTH']),
  whiteLabelDomain: z.string().min(5).max(256),
  metrics: z.record(z.string(), z.number().nullable()),
});

export const updateExecClientReportSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['GENERATED', 'SHARED_WITH_CLIENT', 'ARCHIVED']),
});

export const createNewsletterDigestSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  digestTitle: z.string().min(3).max(200),
  selectedThreadIds: z.array(z.string().min(2).max(128)).min(1).max(20),
  canSpamGdprOptInVerified: z.boolean(),
  toneClashDetected: z.boolean(),
  customNewsletterPrompt: z.string().max(1000).optional(),
});

export const updateNewsletterDigestSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['DIGEST_READY', 'TONE_REVIEW_REQUIRED', 'DISPATCHED_R25']),
});

export const createBulkPostSyncSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  sourceType: z.enum(['CSV', 'NOTION', 'AIRTABLE']),
  rowCount: z.number().int().min(1).max(5000),
  mediaUrls: z.array(z.string().min(3).max(1024)).max(1000),
  atomicAllOrNothing: z.boolean().optional(),
});

export const updateBulkPostSyncSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['SYNCED', 'FAILED_PREFLIGHT', 'ROLLED_BACK']),
});
