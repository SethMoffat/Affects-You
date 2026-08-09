/**
 * Affects You backend entrypoint.
 *
 * One deployable codebase, three logical modules kept in separate directories
 * so they can be split into independent services later without a rewrite:
 *
 *   src/api/        — Main API: auth-adjacent callables the app talks to
 *   src/ingestion/  — Ingestion Worker: Gmail scan + incremental sync
 *   src/radar/      — Radar Worker: source fetching, change detection, impacts
 */

// Main API
export { health } from './api/health';
export { ensureUser } from './api/users';
export { deleteAccount, purgeExtractedData } from './api/account';
export { reviewChangeEvent, adminStats, adminRecentFeedback, jobRetrier } from './api/admin';
// TEMPORARY — removed after first-run setup (see api/bootstrap.ts).
export { bootstrap } from './api/bootstrap';

// Ingestion Worker — Gmail discovery + incremental sync
export { gmailAuthUrl, gmailOAuthCallback, disconnectGmail } from './ingestion/oauth';
export { onGmailScan, startGmailScan } from './ingestion/scan';
export { gmailDailySync, gmailSyncNow } from './ingestion/sync';

// Radar Worker — source monitoring + change detection
export { radarScheduler, onSourceFetch, scanSourceNow } from './radar/worker';

// Impact Engine — ChangeEvent × Relationships → Impacts
export { onImpactMatch } from './impact/worker';

// Notifications — Impact → Alert → push/email
export { onAlertNotify } from './notify/worker';
