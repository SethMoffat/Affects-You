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
import { setGlobalOptions } from 'firebase-functions/v2';

// All functions share one esbuild bundle; 512MiB gives comfortable headroom
// over the 256MiB default that a cold start of the full bundle can exceed.
setGlobalOptions({ region: 'us-central1', memory: '512MiB' });

// Main API
export { health } from './api/health';
export { ensureUser } from './api/users';
export { deleteAccount, purgeExtractedData } from './api/account';
export { reviewChangeEvent, adminStats, adminRecentFeedback, jobRetrier } from './api/admin';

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
