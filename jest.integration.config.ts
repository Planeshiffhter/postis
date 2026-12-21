import base from './jest.foundation.config';
export default {
  ...base,
  displayName: 'postis-integration',
  testTimeout: 30000,
  testMatch: ['<rootDir>/tests/integration/**/*.spec.ts'],
};
