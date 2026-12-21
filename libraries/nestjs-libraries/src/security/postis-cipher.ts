import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from 'node:crypto';
import { dataKey, dataKeyVersion } from './postis-env';

type Context = { tenantId: string; entityId: string };
function material(version: string, ctx: Context) {
  if (!ctx?.tenantId?.trim() || !ctx.entityId?.trim())
    throw new Error('Tenant and entity are required');
  const aad = Buffer.from(
    JSON.stringify(['postis', version, ctx.tenantId, ctx.entityId])
  );
  return {
    key: Buffer.from(
      hkdfSync('sha256', dataKey(version), 'postis:data:v' + version, aad, 32)
    ),
    aad,
  };
}

export function encryptSensitiveText(plaintext: string, ctx: Context) {
  const version = dataKeyVersion();
  const { key, aad } = material(version, ctx);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(aad);
  const body = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  return [
    'v' + version,
    iv.toString('base64url'),
    cipher.getAuthTag().toString('base64url'),
    body.toString('base64url'),
  ].join('.');
}

export function decryptSensitiveText(ciphertext: string, ctx: Context) {
  const parts = /^v([1-9][0-9]{0,5})\.([\w-]{16})\.([\w-]{22})\.([\w-]*)$/.exec(
    ciphertext
  );
  if (!parts) throw new Error('Invalid encrypted envelope');
  const { key, aad } = material(parts[1], ctx);
  const [iv, tag, body] = parts.slice(2).map((s) => {
    const buf = Buffer.from(s, 'base64url');
    if (buf.toString('base64url') !== s)
      throw new Error('Invalid envelope encoding');
    return buf;
  });
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(aad);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]).toString(
    'utf8'
  );
}
