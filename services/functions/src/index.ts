/**
 * Affects You backend entrypoint.
 *
 * One deployable codebase, logical modules kept in separate directories so
 * they can be split into independent services later without a rewrite:
 *
 *   src/api/        — Main API: callables the app talks to
 *   src/ingestion/  — Gmail OAuth + metadata-only service detection
 *   src/policy/     — Policy Watcher: provider polling, diffing, AI summaries
 *   src/notify/     — Notifications: change fan-out, push + email channels
 *   src/providers/  — Change-data providers (Open Terms Archive first)
 */
import { setGlobalOptions } from 'firebase-functions/v2';

// All functions share one esbuild bundle; 512MiB gives comfortable headroom
// over the 256MiB default that a cold start of the full bundle can exceed.
setGlobalOptions({ region: 'us-central1', memory: '512MiB' });

// Main API
export { health } from './api/health';
export { ensureUser } from './api/users';
export { deleteAccount } from './api/account';
export { setWatchedServices } from './api/watches';
export { jobRetrier } from './api/admin';

// Ingestion — Gmail OAuth + service detection (metadata only)
export { gmailAuthUrl, gmailOAuthCallback, disconnectGmail } from './ingestion/oauth';
export { onGmailScan, startGmailScan } from './ingestion/scan';

// Policy Watcher — Open Terms Archive polling + change detection
export { policyScheduler, onPolicyCheck, checkPolicyNow } from './policy/worker';

// Notifications — change fan-out to watchers (push + email)
export { onPolicyNotify } from './notify/worker';
