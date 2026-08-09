/**
 * Firestore security-rules tests. Requires the Firestore emulator:
 *   firebase emulators:exec --only firestore "npm run test:rules"
 * or set FIRESTORE_EMULATOR_HOST before running.
 */
/** @type {import('jest').Config} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/test/rules'],
  testMatch: ['**/*.rules.test.ts'],
  moduleNameMapper: {
    '^@affects-you/shared$': '<rootDir>/../../packages/shared/src/index.ts',
  },
  testTimeout: 20000,
};
