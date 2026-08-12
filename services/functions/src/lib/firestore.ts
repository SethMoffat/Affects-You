import { getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';

if (getApps().length === 0) initializeApp();

export const db: Firestore = getFirestore();
export const storage = getStorage();
export { FieldValue };

/** Epoch milliseconds — the shared model's only timestamp representation. */
export function now(): number {
  return Date.now();
}

/**
 * Every Firestore collection path in one place. Functions return subcollection
 * paths; keep these in sync with firestore.rules and firestore.indexes.json.
 */
export const COL = {
  users: 'users',
  /** Encrypted Gmail refresh tokens — no client rule path exists, ever. */
  gmailTokens: 'gmailTokens',
  /** Supported-services catalog (world-readable, seed/backend-written). */
  services: 'services',
  /** Per-service tracked policy cursors. */
  policies: (serviceId: string) => `services/${serviceId}/policies`,
  /** Global detected policy changes. */
  policyChanges: 'policyChanges',
  /** Per-user watched services (collection-group queried by serviceId). */
  watches: (uid: string) => `users/${uid}/watches`,
  /** Per-user notification delivery records. */
  deliveries: (uid: string) => `users/${uid}/deliveries`,
  /** Pipeline job ledger. */
  jobs: 'jobs',
  /** Append-only audit trail (ids only, never content). */
  auditLogs: 'auditLogs',
} as const;

/** Collection-group ids (must match the subcollection segment names above). */
export const COLLECTION_GROUPS = {
  watches: 'watches',
  policies: 'policies',
} as const;
