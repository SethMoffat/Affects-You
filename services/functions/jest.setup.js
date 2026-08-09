// Keep test output readable: firebase-functions structured logs go to stderr
// and are meaningless in unit tests.
jest.mock('firebase-functions/v2', () => ({
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));
