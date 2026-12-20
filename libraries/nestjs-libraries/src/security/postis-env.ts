import { z } from 'zod';

const EnvSecretSchema = z.object({
  NODE_ENV: z.string().optional(),
  POSTIS_AUTH_SIGNING_SECRET: z.string().min(16).optional(),
  JWT_SECRET: z.string().min(16).optional(),
  POSTIS_AUDIT_HMAC_SECRET: z.string().min(16).optional(),
});

/**
 * Validated environment secret resolver — ZERO hardcoded production secrets.
 * Fails closed when required signing secrets are absent or shorter than 16 chars.
 */
export function getValidatedSigningSecret(override?: string): string {
  if (override && override.trim().length >= 16) {
    return override.trim();
  }
  const parsed = EnvSecretSchema.safeParse(process.env);
  if (parsed.success) {
    const candidate =
      parsed.data.POSTIS_AUTH_SIGNING_SECRET ?? parsed.data.JWT_SECRET;
    if (candidate && candidate.trim().length >= 16) {
      return candidate.trim();
    }
  }
  throw new Error(
    'POSTIS_AUTH_SIGNING_SECRET or JWT_SECRET (min 16 chars) must be configured in the environment'
  );
}

export function getValidatedAuditSecret(override?: string): string {
  if (override && override.trim().length >= 16) {
    return override.trim();
  }
  const parsed = EnvSecretSchema.safeParse(process.env);
  if (parsed.success) {
    const candidate =
      parsed.data.POSTIS_AUDIT_HMAC_SECRET ??
      parsed.data.POSTIS_AUTH_SIGNING_SECRET ??
      parsed.data.JWT_SECRET;
    if (candidate && candidate.trim().length >= 16) {
      return candidate.trim();
    }
  }
  throw new Error(
    'POSTIS_AUDIT_HMAC_SECRET, POSTIS_AUTH_SIGNING_SECRET, or JWT_SECRET (min 16 chars) must be configured'
  );
}
