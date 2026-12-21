import { z } from 'zod';

export const createWcagAltCaptionSchema = z.object({
  idempotencyKey: z.string().min(1).max(128),
  assetUrl: z.string().url(),
  mediaType: z.enum(['IMAGE', 'VIDEO', 'CAROUSEL']),
  altText: z.string().min(1).max(1000),
  vttContent: z.string().max(10000).optional(),
  r10VttVerified: z.boolean().optional(),
});

export const updateWcagAltCaptionSchema = z.object({
  expectedVersion: z.number().int().positive(),
  status: z.enum([
    'COMPLIANT',
    'NEEDS_HUMAN_ALT_REVIEW',
    'BLOCKED',
    'EXEMPTED',
  ]),
  altText: z.string().min(1).max(1000).optional(),
});

export const createDealSignalSchema = z.object({
  idempotencyKey: z.string().min(1).max(128),
  platform: z.enum(['x', 'linkedin', 'reddit', 'bluesky']),
  authorHandle: z.string().min(2).max(128),
  postUrl: z.string().url(),
  postText: z.string().min(1).max(4000),
  matchedKeywords: z.array(z.string().min(1)).min(1),
  publicPostOnly: z.boolean(),
  r38IntentScore: z.number().min(0).max(100),
  r26IcpScore: z.number().min(0).max(100),
});

export const updateDealSignalSchema = z.object({
  expectedVersion: z.number().int().positive(),
  status: z.enum([
    'SQL_QUALIFIED',
    'FILTERED_NOISE',
    'ROUTED_TO_R26_SDR',
    'DISMISSED',
  ]),
});

export const createAgencyBrandBillingSchema = z.object({
  idempotencyKey: z.string().min(1).max(128),
  clientBrandId: z.string().min(1).max(128),
  billingPeriod: z.string().regex(/^\d{4}-\d{2}$/),
  usageUnits: z.number().int().nonnegative(),
  unitCostUsd: z.number().nonnegative(),
  markupPct: z.number(),
});

export const updateAgencyBrandBillingSchema = z.object({
  expectedVersion: z.number().int().positive(),
  status: z.enum([
    'INVOICE_DRAFTED',
    'SYNCED_TO_R20',
    'DISPUTE_UNDER_REVIEW',
    'PAID',
  ]),
});

export const createOAuthTokenHealthSchema = z.object({
  idempotencyKey: z.string().min(1).max(128),
  provider: z.enum(['instagram', 'linkedin', 'x', 'youtube', 'threads']),
  accountHandle: z.string().min(2).max(128),
  rawOAuthToken: z.string().min(8).max(4096),
  expiresInHours: z.number(),
  uptimePct: z.number().min(0).max(100),
  primaryOwnerEmail: z.string().email(),
  adminOoo: z.boolean().optional(),
  backupOwnerEmail: z.string().email().optional(),
});

export const updateOAuthTokenHealthSchema = z.object({
  expectedVersion: z.number().int().positive(),
  status: z.enum([
    'HEALTHY',
    'EXPIRING_SOON',
    'REAUTH_SENT',
    'RECOVERED',
    'REVOKED',
  ]),
});

export const createEnterpriseMcpGuardSchema = z.object({
  idempotencyKey: z.string().min(1).max(128),
  agentId: z.string().min(1).max(128),
  toolName: z.string().min(1).max(128),
  r22Scope: z.enum(['draft-only', 'publish']).optional(),
  toolArgumentsText: z.string().min(1).max(8000),
  humanApprovalVerified: z.boolean().optional(),
});

export const updateEnterpriseMcpGuardSchema = z.object({
  expectedVersion: z.number().int().positive(),
  status: z.enum([
    'DRAFT_CREATED',
    'PENDING_HUMAN_APPROVAL',
    'APPROVED_EXECUTED',
    'BLOCKED_INJECTION',
    'REVOKED',
  ]),
});
