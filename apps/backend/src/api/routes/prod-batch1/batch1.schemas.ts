import { z } from 'zod';
import { ProdDomainError } from '@gitroom/nestjs-libraries/prod/batch1/batch1.repository';

export const DagEdgeSchema = z.object({
  from: z.string().min(1),
  to: z.string().min(1),
});

export const CreateSocialScheduleSchema = z.object({
  tenantId: z.string().min(1).optional(),
  idempotencyKey: z.string().trim().min(1, 'idempotencyKey is required'),
  campaignName: z.string().trim().min(1, 'campaignName is required').max(200),
  content: z.string().trim().min(1, 'content is required').max(10_000),
  networks: z
    .array(z.string().trim().min(1))
    .min(1, 'At least 1 network required'),
  scheduledAtIso: z.string().trim().min(1, 'scheduledAtIso is required'),
  dependencies: z.array(DagEdgeSchema).optional(),
  latencyMs: z.number().optional(),
});

export const UpdateSocialScheduleSchema = z.object({
  tenantId: z.string().min(1).optional(),
  expectedVersion: z.number().int().positive(),
  content: z.string().trim().min(1).max(10_000).optional(),
  scheduledAtIso: z.string().trim().min(1).optional(),
  status: z.enum(['SCHEDULED', 'PAUSED', 'PUBLISHED']).optional(),
});

export const CreateViralHookThreadSchema = z.object({
  tenantId: z.string().min(1).optional(),
  idempotencyKey: z.string().trim().min(1, 'idempotencyKey is required'),
  topic: z.string().trim().min(1, 'topic is required').max(300),
  platform: z.enum(['x', 'linkedin', 'threads', 'bluesky']),
  nodes: z
    .array(
      z.object({
        nodeId: z.string().trim().min(1),
        body: z.string().trim().min(1).max(4000),
      })
    )
    .min(1, 'At least one thread node is required')
    .max(100),
  edges: z.array(DagEdgeSchema).max(1000).optional(),
});

export const UpdateViralHookThreadSchema = z.object({
  nodes: CreateViralHookThreadSchema.shape.nodes.optional(),
  edges: CreateViralHookThreadSchema.shape.edges,
  tenantId: z.string().min(1).optional(),
  expectedVersion: z.number().int().positive(),
  topic: z.string().trim().min(1).max(300).optional(),
  status: z.enum(['DRAFT', 'APPROVED', 'PUBLISHED']).optional(),
});

export const CreateVideoJobSchema = z.object({
  tenantId: z.string().min(1).optional(),
  idempotencyKey: z.string().trim().min(1, 'idempotencyKey is required'),
  title: z.string().trim().min(1, 'title is required').max(200),
  aspectRatio: z.enum(['9:16', '1:1', '16:9']),
  scenes: z
    .array(
      z.object({
        caption: z.string().trim().min(1).max(500),
        durationSec: z.number().int().min(1).max(60),
      })
    )
    .min(1, 'At least one scene is required'),
  latencyMs: z.number().optional(),
});

export const UpdateVideoJobSchema = z.object({
  tenantId: z.string().min(1).optional(),
  expectedVersion: z.number().int().positive(),
  title: z.string().trim().min(1).max(200).optional(),
  status: z.enum(['QUEUED', 'RENDERING', 'READY', 'FAILED']).optional(),
});

export const CreativeVariantSchema = z.object({
  variantId: z.string().trim().min(1),
  headline: z.string().trim().min(1).max(300),
  weight: z.number().min(0),
  impressions: z.number().int().min(0).default(0),
  conversions: z.number().int().min(0).default(0),
  paused: z.boolean().optional(),
});

export const CreateAbExperimentSchema = z.object({
  tenantId: z.string().min(1).optional(),
  idempotencyKey: z.string().trim().min(1, 'idempotencyKey is required'),
  experimentName: z
    .string()
    .trim()
    .min(1, 'experimentName is required')
    .max(200),
  variants: z
    .array(CreativeVariantSchema)
    .min(2, 'At least 2 variants required'),
});

export const UpdateAbExperimentSchema = z.object({
  tenantId: z.string().min(1).optional(),
  expectedVersion: z.number().int().positive(),
  status: z.enum(['RUNNING', 'PAUSED', 'CONCLUDED']).optional(),
  variants: z.array(CreativeVariantSchema).min(2).optional(),
});

export const AssignAbVariantSchema = z.object({
  tenantId: z.string().min(1).optional(),
  subjectId: z.string().trim().min(1, 'subjectId is required'),
});

export const CreateInboxTriageClusterSchema = z.object({
  tenantId: z.string().min(1).optional(),
  idempotencyKey: z.string().trim().min(1, 'idempotencyKey is required'),
  clusterTitle: z.string().trim().min(1, 'clusterTitle is required').max(200),
  messages: z
    .array(
      z.object({
        messageId: z.string().trim().min(1),
        channel: z.string().trim().min(1),
        authorHandle: z.string().trim().min(1),
        body: z.string().trim().min(1).max(5000),
      })
    )
    .min(1, 'At least one message is required'),
  triageRules: z
    .array(z.object({ ruleId: z.string().trim().min(1) }))
    .optional(),
  ruleEdges: z.array(DagEdgeSchema).optional(),
});

export const UpdateInboxTriageClusterSchema = z.object({
  tenantId: z.string().min(1).optional(),
  expectedVersion: z.number().int().positive(),
  status: z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED']).optional(),
  priority: z.enum(['P0_CRISIS', 'P1_HIGH', 'P2_NORMAL', 'P3_LOW']).optional(),
});

type DeepRequired<T> = T extends Array<infer U>
  ? Array<DeepRequired<U>>
  : T extends Record<string, unknown>
  ? { [K in keyof T]-?: DeepRequired<T[K]> }
  : T;

export function parseZodOrThrow<TOutput>(
  schema: z.ZodType<TOutput>,
  input: unknown
): DeepRequired<TOutput> {
  const result = schema.safeParse(input);
  if (!result.success) {
    const details = result.error.issues
      .map((i) => `${i.path.join('.') || 'body'}: ${i.message}`)
      .join('; ');
    throw new ProdDomainError(400, 'VALIDATION_ERROR', details);
  }
  return result.data as DeepRequired<TOutput>;
}
