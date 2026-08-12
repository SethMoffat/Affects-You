import { createHash } from 'node:crypto';

/** SHA-256 lowercase hex digest (64 chars) of a UTF-8 string. */
export function sha256(input: string): string {
  return createHash('sha256').update(input, 'utf8').digest('hex');
}

/** Joins id parts. A control character can never appear inside a part, so no
 * two distinct part lists ever collide. */
const PART_SEPARATOR = String.fromCharCode(0);

/**
 * Deterministic Firestore document id from identifying parts. Same parts ->
 * same id, so writers can use create() as an idempotency gate: retries and
 * duplicate deliveries collapse into ALREADY_EXISTS.
 *
 * The first part conventionally names the entity type ('pc', 'job', ...) and
 * is included in the hash. Empty-string parts are positionally significant.
 */
export function deterministicId(...parts: string[]): string {
  return `${parts[0] ?? 'id'}_${sha256(parts.join(PART_SEPARATOR)).slice(0, 32)}`;
}
