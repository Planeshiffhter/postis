import { z } from 'zod';

export const CreateEmailEdgeDeliverySchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  senderDomain: z.string().min(3).max(160),
  recipientEmail: z.string().email().max(180),
  direction: z.enum(['OUTBOUND', 'INBOUND_REPLY']),
  mtaStsMode: z.enum(['enforce', 'testing']),
  subject: z.string().min(1).max(240),
  dkimSignatureHex: z.string().min(16).max(256).optional(),
});

export const UpdateEmailEdgeDeliverySchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['ENQUEUED', 'QUEUED_DEGRADED', 'DELIVERED', 'BOUNCED']),
});

export const CreateEnterpriseScimSyncSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  idpProtocol: z.enum(['saml2', 'oidc']),
  idpIssuerUrl: z.string().min(8).max(256),
  scimGroups: z.array(z.string().min(1).max(120)).min(1).max(100),
  previousAuditHash: z.string().min(6).max(128).optional(),
});

export const UpdateEnterpriseScimSyncSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['SYNCED', 'ROTATED', 'SUSPENDED']),
  scimGroups: z.array(z.string().min(1).max(120)).min(1).max(100).optional(),
});

export const CreateLightRagGraphSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  corpusNamespace: z.string().min(1).max(120),
  entities: z.array(z.string().min(1).max(120)).min(1).max(200),
  edges: z
    .array(
      z.object({
        from: z.string().min(1).max(120),
        to: z.string().min(1).max(120),
        relation: z.string().min(1).max(80),
      })
    )
    .max(500),
  hopDepth: z.number().int().min(1).max(10),
  enforceAcyclic: z.boolean().optional(),
});

export const UpdateLightRagGraphSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['INDEXED', 'LEXICAL_FALLBACK', 'COMPACTED']),
  hopDepth: z.number().int().min(1).max(10).optional(),
});

export const CreateVoiceTtsSessionSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  locale: z.string().min(2).max(24),
  voiceProfile: z.string().min(1).max(80),
  codec: z.enum(['opus', 'pcm16']),
  vadThreshold: z.number().min(0).max(1),
  transcriptText: z.string().min(1).max(10_000),
  estimatedTtfaMs: z.number().min(0).max(30_000).optional(),
});

export const UpdateVoiceTtsSessionSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['STREAMING', 'TEXT_TRANSCRIPT_FALLBACK', 'COMPLETED']),
  vadThreshold: z.number().min(0).max(1).optional(),
});

export const CreateOcrExtractionJobSchema = z.object({
  idempotencyKey: z.string().min(3).max(128),
  filename: z.string().min(1).max(200),
  mimeType: z.string().min(3).max(120),
  pageCount: z.number().int().min(1).max(500),
  confidenceScore: z.number().min(0).max(1),
  extractedMarkdown: z.string().min(1).max(100_000),
  wordBoundingBoxCount: z.number().int().min(0).max(1_000_000),
  msPerPage: z.number().min(0).max(60_000).optional(),
});

export const UpdateOcrExtractionJobSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['EXTRACTED', 'TESSERACT_CPU_FALLBACK', 'VERIFIED', 'FAILED']),
});
