function readSecret(name: string, value: string | undefined, min: number) {
  const secret = value?.trim();
  if (!secret || secret.length < min)
    throw new Error(`${name} must be configured (at least ${min} characters)`);
  return secret;
}

export function getValidatedSigningSecret(override?: string) {
  return readSecret(
    'POSTIS_AUTH_SIGNING_SECRET',
    override ?? process.env.POSTIS_AUTH_SIGNING_SECRET,
    16
  );
}

export function getValidatedAuditSecret(override?: string) {
  const key = readSecret(
    'POSTIS_AUDIT_HMAC_SECRET',
    override ?? process.env.POSTIS_AUDIT_HMAC_SECRET,
    32
  );
  if (
    [
      process.env.POSTIS_AUTH_SIGNING_SECRET?.trim(),
      process.env.JWT_SECRET?.trim(),
    ].includes(key)
  )
    throw new Error('Audit and signing keys must be distinct');
  return key;
}

export function dataKeyVersion() {
  const version = process.env.POSTIS_DATA_KEY_VERSION ?? '1';
  if (!/^[1-9][0-9]{0,5}$/.test(version))
    throw new Error('Invalid POSTIS_DATA_KEY_VERSION');
  return version;
}

export function dataKey(version: string) {
  if (!/^[1-9][0-9]{0,5}$/.test(version))
    throw new Error('Invalid data key version');
  const name =
    version === dataKeyVersion()
      ? 'POSTIS_DATA_ENCRYPTION_KEY'
      : 'POSTIS_DATA_ENCRYPTION_KEY_V' + version;
  const key = readSecret(name, process.env[name], 32);
  if (
    [
      process.env.POSTIS_AUDIT_HMAC_SECRET,
      process.env.POSTIS_AUTH_SIGNING_SECRET,
      process.env.JWT_SECRET,
    ].some((v) => v?.trim() === key)
  )
    throw new Error('Data key must be independent');
  return key;
}
