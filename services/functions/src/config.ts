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
export const GEMINI_EXTRACTION_MODEL = defineString('GEMINI_EXTRACTION_MODEL', {
  default: 'gemini-2.5-flash',
});
export const GEMINI_RADAR_MODEL = defineString('GEMINI_RADAR_MODEL', {
  default: 'gemini-2.5-flash',
});

export const REGION = 'us-central1';

/** ChangeEvents at or above this confidence auto-confirm; below goes to admin review. */
export const CHANGE_EVENT_AUTO_CONFIRM_CONFIDENCE = 0.8;

/** Impacts below this confidence are created but never notified until reviewed. */
export const IMPACT_NOTIFY_MIN_CONFIDENCE = 0.6;

/** Sources with this many consecutive failures flip to 'failing' (admin attention). */
export const SOURCE_FAILING_THRESHOLD = 5;
