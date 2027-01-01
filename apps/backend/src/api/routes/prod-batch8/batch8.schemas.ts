import { z } from 'zod';

export const CreateRegionalShardSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  homeRegion: z.string().min(3).max(40),
  replicaRegions: z.array(z.string().min(3).max(40)).max(10),
  edgeToRegionTtfbMs: z.number().min(1).max(10_000),
});

export const UpdateRegionalShardSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['ROUTED', 'DEGRADED_SINGLE_REGION', 'PROMOTED']),
  replicaRegions: z.array(z.string().min(3).max(40)).max(10).optional(),
});

export const CreateFederationLinkSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  peerTenantId: z.string().min(2).max(120),
  requestedCapabilities: z.array(z.string().min(1).max(80)).min(1).max(30),
  peerCapabilities: z.array(z.string().min(1).max(80)).min(1).max(30),
  handshakeSignatureHex: z.string().min(16).max(256).optional(),
});

export const UpdateFederationLinkSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['NEGOTIATED', 'SUSPENDED', 'REVOKED']),
});

export const CreateWebWorkspaceSessionSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  activeRoute: z.enum([
    '/calendar',
    '/compose',
    '/analytics',
    '/approvals',
    '/channels',
  ]),
  commandPaletteEnabled: z.boolean(),
  wcagCriticalViolations: z.number().int().min(0).max(100),
  lcpMs: z.number().min(1).max(30_000),
  clsScore: z.number().min(0).max(5),
  inpMs: z.number().min(1).max(10_000),
});

export const UpdateWebWorkspaceSessionSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['ACTIVE', 'STANDALONE_DEGRADED', 'SIGNED_OUT']),
  activeRoute: z
    .enum(['/calendar', '/compose', '/analytics', '/approvals', '/channels'])
    .optional(),
});

export const CreateDesktopSyncStateSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  deviceId: z.string().min(2).max(120),
  platform: z.enum(['windows', 'macos', 'linux']),
  lastSeq: z.number().int().min(0),
  pendingOpsCount: z.number().int().min(0).max(100_000),
  coldLaunchMs: z.number().min(1).max(30_000),
  idleRamMb: z.number().min(1).max(4096),
  airGappedMode: z.boolean(),
});

export const UpdateDesktopSyncStateSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['SYNCED', 'OFFLINE_LOCAL_ONLY', 'RECONCILED']),
  incomingSeq: z.number().int().min(0).optional(),
  pendingOpsCount: z.number().int().min(0).max(100_000).optional(),
});

export const CreatePlatformBindingSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  platformId: z.string().min(2).max(80),
  participatingRepos: z.array(z.string().min(2).max(40)).min(1).max(20),
  sdkHopOverheadMs: z.number().min(0).max(5000),
  zedTokenPlain: z.string().min(4).max(256),
  standaloneModeGuaranteed: z.boolean(),
});

export const UpdatePlatformBindingSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['BOUND', 'STANDALONE_FALLBACK', 'UNBOUND']),
  fallbackReason: z.string().min(2).max(120).optional(),
});
