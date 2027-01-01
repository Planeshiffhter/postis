import type { Config } from 'jest';

const config: Config = {
  displayName: 'postis-foundation-gate',
  testEnvironment: 'node',
  rootDir: '.',
  testMatch: [
    '<rootDir>/tests/ci/**/*.spec.ts',
    '<rootDir>/tests/security/**/*.spec.ts',
    '<rootDir>/tests/foundation/**/*.spec.ts',
    '<rootDir>/tests/foundation/**/*.spec.tsx',
    '<rootDir>/tests/pr80/**/*.spec.ts',
  ],
  transform: {
    '^.+\\.tsx?$': [
      'ts-jest',
      {
        tsconfig: '<rootDir>/tsconfig.foundation.json',
      },
    ],
  },
  moduleNameMapper: {
    '^@gitroom/nestjs-libraries/(.*)$':
      '<rootDir>/libraries/nestjs-libraries/src/$1',
    '^@gitroom/backend/(.*)$': '<rootDir>/apps/backend/src/$1',
  },
};

export default config;
