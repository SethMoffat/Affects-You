import { logger } from 'firebase-functions/v2';

/**
 * Structured logging shim over the Functions v2 logger (jest.setup.js mocks
 * 'firebase-functions/v2' so unit tests stay silent — keep this import).
 * Meta objects must never contain secrets, tokens, or raw email/policy
 * bodies — ids and counts only.
 */
type Meta = Record<string, unknown>;

export const log = {
  info(message: string, meta?: Meta): void {
    logger.info(message, meta ?? {});
  },
  warn(message: string, meta?: Meta): void {
    logger.warn(message, meta ?? {});
  },
  error(message: string, meta?: Meta): void {
    logger.error(message, meta ?? {});
  },
};
