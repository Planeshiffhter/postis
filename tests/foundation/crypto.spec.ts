import { randomBytes } from 'node:crypto';
import {
  assertAcyclicDag,
  canonicalJson,
  computeAuditHmac,
  verifyAuditHmac,
  encryptSensitiveText,
  decryptSensitiveText,
} from '../../libraries/nestjs-libraries/src/prod/batch1/batch1.repository';
import {
  getValidatedAuditSecret,
  getValidatedSigningSecret,
} from '../../libraries/nestjs-libraries/src/security/postis-env';

const ctx = { tenantId: 'a', entityId: '1' };
const env = process.env;
beforeEach(() => {
  process.env = {
    ...env,
    POSTIS_DATA_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
    POSTIS_DATA_KEY_VERSION: '1',
    POSTIS_AUDIT_HMAC_SECRET: randomBytes(32).toString('hex'),
  };
});
afterEach(() => {
  process.env = env;
});
it('binds envelopes to a workspace and entity and supports deliberate key rotation', () => {
  const first = encryptSensitiveText('private', ctx);
  expect(encryptSensitiveText('private', ctx)).not.toEqual(first);
  expect(decryptSensitiveText(first, ctx)).toBe('private');
  expect(() =>
    decryptSensitiveText(first, { ...ctx, tenantId: 'b' })
  ).toThrow();
  expect(() =>
    decryptSensitiveText(first, { ...ctx, entityId: 'other' })
  ).toThrow();
  process.env.POSTIS_DATA_KEY_VERSION = '2';
  process.env.POSTIS_DATA_ENCRYPTION_KEY_V1 =
    process.env.POSTIS_DATA_ENCRYPTION_KEY;
  process.env.POSTIS_DATA_ENCRYPTION_KEY = randomBytes(32).toString('hex');
  expect(decryptSensitiveText(first, ctx)).toBe('private');
  expect(encryptSensitiveText('second', ctx)).toMatch(/^v2\./);
  delete process.env.POSTIS_DATA_ENCRYPTION_KEY_V1;
  expect(() => decryptSensitiveText(first, ctx)).toThrow();
});
it('rejects malformed and modified tags or missing key material', () => {
  const first = encryptSensitiveText('ok', ctx);
  for (const raw of [
    'bad',
    first + '.unexpected',
    first + 'A',
    first.replace(/^v1/, 'v0'),
  ])
    expect(() => decryptSensitiveText(raw, ctx)).toThrow();
  process.env.POSTIS_DATA_ENCRYPTION_KEY = process.env.POSTIS_AUDIT_HMAC_SECRET;
  expect(() => encryptSensitiveText('abc', ctx)).toThrow();
  delete process.env.POSTIS_DATA_ENCRYPTION_KEY;
  expect(() => encryptSensitiveText('def', ctx)).toThrow();
  delete process.env.POSTIS_AUDIT_HMAC_SECRET;
  expect(() => getValidatedAuditSecret()).toThrow();
  expect(() => getValidatedSigningSecret('small')).toThrow();
});
it('authenticates stored JSON with stable key ordering and distinct chain links', () => {
  const data = {
    b: 2,
    a: [true, { x: 'v' }],
    unused: undefined as string | undefined,
  };
  const sig = computeAuditHmac('F', 't', 'i', 1, 'OK', data);
  expect(
    verifyAuditHmac(
      sig,
      'F',
      't',
      'i',
      1,
      'OK',
      JSON.parse(canonicalJson(data))
    )
  ).toBe(true);
  expect(verifyAuditHmac(sig, 'F', 't', 'i', 2, 'OK', data, sig)).toBe(false);
  expect(verifyAuditHmac('bad', 'F', 't', 'i', 1, 'OK', data)).toBe(false);
});
it('sorts a dependency graph and rejects missing vertices and cycles', () => {
  const edge = { from: 'a', to: 'b' };
  expect(assertAcyclicDag(['b', 'a'], [edge])).toEqual(['a', 'b']);
  expect(() => assertAcyclicDag(['a'], [edge])).toThrow();
  expect(() => assertAcyclicDag(['a'], [{ from: 'a', to: 'a' }])).toThrow();
  expect(() =>
    assertAcyclicDag(['a', 'b'], [edge, { from: 'b', to: 'a' }])
  ).toThrow();
});
