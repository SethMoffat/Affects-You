/**
 * End-to-end policy-pipeline tests. Requires the Firestore emulator:
 *   firebase emulators:exec --only firestore --project demo-affects-pipeline \
 *     "jest --config jest.pipeline.config.js --runInBand"
 *
 * Never touches production: jest.pipeline.env.js refuses to run without an
 * emulator host and a demo- project id, and every external service (provider,
 * Gemini, push, email, Storage) is mocked.
 */
/** @type {import('jest').Config} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/src/pipeline-tests'],
  testMatch: ['**/*.e2e.ts'],
  setupFiles: ['<rootDir>/jest.pipeline.env.js'],
  setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
  moduleNameMapper: {
    '^@affects-you/shared$': '<rootDir>/../../packages/shared/src/index.ts',
  },
  testTimeout: 300000,
  maxWorkers: 1,
};
