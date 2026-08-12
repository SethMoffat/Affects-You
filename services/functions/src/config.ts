import { defineSecret, defineString } from 'firebase-functions/params';

/**
 * Secrets — stored in Google Secret Manager, never in code or env files.
 * Bind to functions via `secrets: [...]` in their options.
 */
export const GEMINI_API_KEY = defineSecret('GEMINI_API_KEY');
export const GOOGLE_OAUTH_CLIENT_SECRET = defineSecret('GOOGLE_OAUTH_CLIENT_SECRET');
export const RESEND_API_KEY = defineSecret('RESEND_API_KEY');
/** 32-byte base64 key for AES-256-GCM encryption of stored Gmail refresh tokens. */
export const TOKEN_ENCRYPTION_KEY = defineSecret('TOKEN_ENCRYPTION_KEY');

/** Non-secret configuration — supplied via .env files per environment. */
export const GOOGLE_OAUTH_CLIENT_ID = defineString('GOOGLE_OAUTH_CLIENT_ID', { default: '' });
export const GMAIL_OAUTH_REDIRECT_URI = defineString('GMAIL_OAUTH_REDIRECT_URI', { default: '' });
export const APP_PUBLIC_URL = defineString('APP_PUBLIC_URL', {
  default: 'http://localhost:8081',
});
export const ALERT_EMAIL_FROM = defineString('ALERT_EMAIL_FROM', {
  default: 'Affects You <alerts@example.com>',
});
/** Model used to judge and summarize policy diffs. */
export const GEMINI_POLICY_MODEL = defineString('GEMINI_POLICY_MODEL', {
  default: 'gemini-3.6-flash',
});

/**
 * Open Terms Archive integration. The collection's API endpoint is resolved
 * at runtime from opentermsarchive.org/collections.json (OTA collections run
 * on servers that move); OTA_API_BASE_URL pins it explicitly when set —
 * used by tests and available as an operational escape hatch.
 */
export const OTA_COLLECTION_ID = defineString('OTA_COLLECTION_ID', { default: 'contrib' });
export const OTA_API_BASE_URL = defineString('OTA_API_BASE_URL', { default: '' });

export const REGION = 'us-central1';

/** Tracked policies with this many consecutive provider failures flip to 'failing'. */
export const POLICY_FAILING_THRESHOLD = 5;

/** How many policy-check jobs one scheduler tick may enqueue. */
export const POLICY_CHECK_BATCH_LIMIT = 300;

/** Hours between provider checks per policy (OTA crawls twice daily). */
export const POLICY_CHECK_INTERVAL_HOURS = 12;
