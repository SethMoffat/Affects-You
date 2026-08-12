import { z } from 'zod';
import { CountryCode, Millis } from './common';
import { DetectedServiceSchema } from './watch';

export const GmailScanStatus = z.enum(['never', 'scanning', 'done', 'error']);
export type GmailScanStatus = z.infer<typeof GmailScanStatus>;

export const GmailConnectionSchema = z.object({
  connected: z.boolean().default(false),
  /** Gmail address the grant belongs to (may differ from sign-in email). */
  emailAddress: z.string().email().optional(),
  scanStatus: GmailScanStatus.default('never'),
  /** When the current/last scan was kicked off — the stale-scan guard's clock. */
  scanStartedAt: Millis.optional(),
  lastScanAt: Millis.optional(),
  /** Set when scanStatus === 'error'. Human-readable, never contains tokens. */
  scanError: z.string().optional(),
  /**
   * sha256 of the OAuth state currently awaiting Google's callback. Written
   * by gmailAuthUrl, required + cleared by the callback: a state that was
   * never requested through this user's session is rejected (connect-CSRF).
   */
  pendingConnect: z.string().optional(),
  /**
   * Supported services the scan detected, ranked best-first. Only catalog
   * services ever appear; unsupported senders are dropped at detection time.
   */
  detected: z.array(DetectedServiceSchema).max(20).default([]),
});
export type GmailConnection = z.infer<typeof GmailConnectionSchema>;

/**
 * How the user hears about meaningful changes. Both on by default;
 * push-only / email-only / neither are all valid. In-app history always shows
 * everything regardless.
 */
export const NotificationPrefsSchema = z.object({
  push: z.boolean().default(true),
  email: z.boolean().default(true),
});
export type NotificationPrefs = z.infer<typeof NotificationPrefsSchema>;

export const UserSchema = z.object({
  uid: z.string(),
  email: z.string().email(),
  displayName: z.string().optional(),
  photoUrl: z.string().url().optional(),
  country: CountryCode.optional(),
  timezone: z.string().optional(),
  notifications: NotificationPrefsSchema.default({}),
  gmail: GmailConnectionSchema.default({}),
  /** Expo push tokens for this user's devices. */
  pushTokens: z.array(z.string()).default([]),
  /**
   * Denormalized copy of the user's watched serviceIds (source of truth is
   * users/{uid}/watches). Maintained by the setWatchedServices callable;
   * lets the app and workers avoid a subcollection read.
   */
  watchedServiceIds: z.array(z.string()).default([]),
  onboardingComplete: z.boolean().default(false),
  createdAt: Millis,
  updatedAt: Millis,
});
export type User = z.infer<typeof UserSchema>;
