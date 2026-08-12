import { COL, db, now } from './firestore';
import { log } from './logger';

/**
 * Append-only audit trail of consequential transitions. Entries carry ids and
 * enums only — never document content, tokens, or user text. Audit failures
 * are logged but never fail the operation being audited.
 */
export async function audit(event: string, payload: Record<string, unknown>): Promise<void> {
  try {
    await db.collection(COL.auditLogs).add({ event, payload, at: now() });
  } catch (err) {
    log.warn('audit write failed', { event, err: String(err) });
  }
}
