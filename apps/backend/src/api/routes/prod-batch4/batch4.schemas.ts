import { z } from 'zod';

export const CreateApiKeyGrantSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  grantName: z.string().min(1).max(120),
  sdkTarget: z.enum(['typescript', 'python', 'go']),
  scopes: z.array(z.string().min(1).max(80)).min(1).max(30),
  openApiContractText: z.string().min(2).max(20_000),
});

export const UpdateApiKeyGrantSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['ACTIVE', 'ROTATED', 'REVOKED']),
  scopes: z.array(z.string().min(1).max(80)).min(1).max(30).optional(),
});

export const CreateStoragePartitionSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  tableName: z.string().min(1).max(120),
  timeRangeBucket: z.string().min(4).max(32),
  partitionCount: z.number().int().min(1).max(1024),
  retentionDays: z.number().int().min(1).max(36500),
  complianceTier: z.enum(['STANDARD', 'SOC2', 'FINRA']),
  objectStoreUri: z.string().min(5).max(500),
  estimatedRowCount: z.number().int().min(0).max(5_000_000_000),
});

export const UpdateStoragePartitionSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['PROVISIONED', 'BACKED_UP', 'ARCHIVED']),
  retentionDays: z.number().int().min(1).max(36500).optional(),
});

export const CreateE2eeVaultSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  vaultLabel: z.string().min(1).max(120),
  keyId: z.string().min(2).max(120),
  sensitivePlaintext: z.string().min(1).max(16_000),
  allowedReaders: z.array(z.string().min(1).max(120)).min(1).max(50),
});

export const UpdateE2eeVaultSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['SEALED', 'ROTATED', 'DESTROYED']),
  allowedReaders: z.array(z.string().min(1).max(120)).min(1).max(50).optional(),
});

export const CreateOnboardingImportSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  sourcePlatform: z.enum(['csv', 'notion', 'buffer', 'hootsuite']),
  templateId: z.string().min(1).max(120),
  rawTitles: z.array(z.string().min(1).max(240)).min(1).max(500),
  estimatedLcpMs: z.number().min(50).max(10_000).optional(),
});

export const UpdateOnboardingImportSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum([
    'IMPORT_PENDING',
    'TEMPLATE_SELECTED',
    'PREVIEW_VALIDATED',
    'COMPLETED',
  ]),
  templateId: z.string().min(1).max(120).optional(),
});

export const CreateBillingEntitlementSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  stripeCustomerId: z.string().min(3).max(120),
  planTier: z.enum(['FREE', 'PRO', 'ENTERPRISE']),
  billingWindow: z.string().min(4).max(32),
  consumedUnits: z.number().int().min(0).max(100_000_000),
  stripeWebhookPayload: z.string().min(2).max(20_000),
  stripeSignatureHex: z.string().min(16).max(256),
});

export const UpdateBillingEntitlementSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['ACTIVE', 'PAST_DUE', 'CANCELED']),
  planTier: z.enum(['FREE', 'PRO', 'ENTERPRISE']).optional(),
  consumedUnits: z.number().int().min(0).max(100_000_000).optional(),
});
