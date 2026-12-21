import { z } from 'zod';

export const createUtmTaxonomySchema = z.object({
  idempotencyKey: z.string().min(1).max(128),
  baseUrl: z.string().url(),
  utmSource: z.enum(['linkedin', 'x', 'instagram', 'youtube', 'newsletter']),
  utmMedium: z.enum(['organic_social', 'paid_social', 'email', 'partner']),
  utmCampaign: z.string().min(1).max(128),
  autoNormalizeLegacy: z.boolean().optional(),
});

export const updateUtmTaxonomySchema = z.object({
  expectedVersion: z.number().int().positive(),
  status: z.enum([
    'GOVERNED_CLEAN',
    'AUTO_NORMALIZED',
    'BLOCKED_MALFORMED',
    'ARCHIVED',
  ]),
});

export const createMediaSemanticSearchSchema = z.object({
  idempotencyKey: z.string().min(1).max(128),
  r22BrandBucketId: z.string().min(2).max(64),
  assetKey: z.string().min(3).max(512),
  r38VisualTags: z.array(z.string().min(1)),
  queryText: z.string().min(1).max(512),
});

export const updateMediaSemanticSearchSchema = z.object({
  expectedVersion: z.number().int().positive(),
  status: z.enum([
    'INDEXED_READY',
    'ASYNC_AUTO_TAG_PENDING',
    'DEGRADED_LEXICAL_ONLY',
    'ARCHIVED',
  ]),
  r38VisualTags: z.array(z.string().min(1)).optional(),
});

export const createLaunchWarRoomSchema = z.object({
  idempotencyKey: z.string().min(1).max(128),
  eventName: z.string().min(2).max(200),
  scheduledLaunchIso: z.string().datetime(),
  channelCount: z.number().int().positive().max(100),
  clockSkewMs: z.number().int(),
  ntpResyncEnabled: z.boolean().optional(),
  armedForLaunch: z.boolean().optional(),
  launchKeyVerified: z.boolean().optional(),
});

export const updateLaunchWarRoomSchema = z.object({
  expectedVersion: z.number().int().positive(),
  status: z.enum([
    'COUNTDOWN_ARMED',
    'NTP_RESYNC_QUEUED',
    'LAUNCHED',
    'ABORTED',
  ]),
});

export const createSovereignPodSchema = z.object({
  idempotencyKey: z.string().min(1).max(128),
  regionPod: z.enum(['EU', 'US', 'IN']),
  targetWriteRegion: z.enum(['EU', 'US', 'IN']),
  complianceRegime: z.enum(['GDPR', 'DPDP_INDIA', 'US_SOC2']),
  edgeReadProxyEnabled: z.boolean().optional(),
});

export const updateSovereignPodSchema = z.object({
  expectedVersion: z.number().int().positive(),
  status: z.enum([
    'REGION_PINNED',
    'EDGE_READ_PROXY_ACTIVE',
    'MIGRATION_LOCKED',
    'DECOMMISSIONED',
  ]),
});

export const createDmLeadFunnelSchema = z.object({
  idempotencyKey: z.string().min(1).max(128),
  platform: z.enum(['instagram', 'x']),
  triggerKeyword: z.string().min(1).max(64),
  r29LeadMagnetUrl: z.string().url(),
  r26CrmCampaignId: z.string().min(1).max(128),
  hourlyDmCap: z.number().int(),
  igRateLimitNearCap: z.boolean().optional(),
});

export const updateDmLeadFunnelSchema = z.object({
  expectedVersion: z.number().int().positive(),
  status: z.enum(['FUNNEL_ACTIVE', 'PACED_QUEUE_ACTIVE', 'PAUSED', 'ARCHIVED']),
});
