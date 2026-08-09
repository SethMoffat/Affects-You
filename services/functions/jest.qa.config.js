/**
 * 500-user QA/reliability/scalability simulation. Requires emulators:
 *   npx firebase emulators:exec --only firestore,storage,pubsub --project demo-affects-qa \
 *     "npx jest --config jest.qa.config.js --runInBand"
 * Never run against production: the demo- project prefix keeps the Admin SDK
 * emulator-only, and jest.qa.env.js refuses to run without emulator hosts.
 */
/** @type {import('jest').Config} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/src/qa'],
  testMatch: ['**/*.qa.ts'],
  setupFiles: ['<rootDir>/jest.qa.env.js'],
  setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
  moduleNameMapper: {
    '^@affects-you/shared$': '<rootDir>/../../packages/shared/src/index.ts',
  },
  testTimeout: 1_800_000,
  maxWorkers: 1,
};
