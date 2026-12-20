import { z } from 'zod';

export const createAgencyPortalSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  clientOrgName: z.string().min(2).max(120),
  customDomain: z.string().min(4).max(253),
  dnsVerified: z.boolean(),
  brandPrimaryHex: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  approvalSlaSeconds: z.number().int().min(1).max(3600).optional(),
  magicLinkToken: z.string().min(32).max(128).optional(),
});

export const updateAgencyPortalSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['ACTIVE', 'CLIENT_APPROVED', 'SUSPENDED']),
  dnsVerified: z.boolean().optional(),
  approvalSlaSeconds: z.number().int().min(1).max(3600).optional(),
});

export const complianceStageSchema = z.object({
  stageId: z.string().min(2).max(64),
  spicedbTuple: z.string().min(3).max(256),
  dependsOn: z.array(z.string().min(2).max(64)).max(16),
  approved: z.boolean(),
});

export const createComplianceGateSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  regime: z.enum(['FINRA', 'FDA', 'SEC', 'BRAND_LEGAL']),
  stages: z.array(complianceStageSchema).min(1).max(16),
  r38LintScore: z.number().min(0).max(1),
  r03SlaNudgeHours: z.number().int().min(1).max(168).optional(),
});

export const updateComplianceGateSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['PENDING_REVIEW', 'PUBLISHED', 'REJECTED']),
  approvedStageIds: z.array(z.string().min(2).max(64)).optional(),
});

export const createRevenueAttributionSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  platform: z.enum(['linkedin', 'x', 'instagram', 'youtube', 'threads']),
  destinationUrl: z.string().min(8).max(2048),
  utmCampaign: z.string().min(2).max(128),
  r26DealId: z.string().min(2).max(128).optional(),
  attributedRevenueUsd: z.number().min(0).max(100_000_000).optional(),
});

export const updateRevenueAttributionSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['TRACKED', 'CLOSED_WON', 'ARCHIVED']),
  r26DealId: z.string().min(2).max(128).optional(),
  attributedRevenueUsd: z.number().min(0).max(100_000_000).optional(),
});

export const createProgrammaticVideoSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  templateId: z.string().min(2).max(128),
  aspectRatio: z.enum(['9:16', '16:9', '1:1']),
  scriptText: z.string().min(5).max(4000),
  r2MediaTtlSeconds: z.number().int(),
  renderDurationSec: z.number().int().min(1).max(600).optional(),
});

export const updateProgrammaticVideoSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['QUEUED', 'RENDERED', 'RETRY_SCHEDULED', 'FAILED']),
  renderDurationSec: z.number().int().min(1).max(600).optional(),
  retryCount: z.number().int().min(0).max(10).optional(),
});

export const createGenerativeVisualSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  brandLoraModelId: z.string().min(2).max(128),
  promptText: z.string().min(3).max(2000),
  r38NsfwScore: z.number().min(0).max(1),
  ctrUpliftPct: z.number().min(-100).max(1000).optional(),
});

export const updateGenerativeVisualSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['VERIFIED', 'PUBLISHED', 'QUARANTINED']),
  ctrUpliftPct: z.number().min(-100).max(1000).optional(),
});
