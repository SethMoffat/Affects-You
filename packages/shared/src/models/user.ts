import { z } from 'zod';
import { CountryCode, Millis } from './common';

export const GmailScanStatus = z.enum(['never', 'scanning', 'done', 'error']);
export type GmailScanStatus = z.infer<typeof GmailScanStatus>;

export const GmailConnectionSchema = z.object({
  connected: z.boolean().default(false),
  /** Gmail address the grant belongs to (may differ from sign-in email). */
  emailAddress: z.string().email().optional(),
  /** Gmail history cursor for incremental sync. */
  historyId: z.string().optional(),
  /** Expiry (millis) of the active users.watch registration, if any. */
  watchExpiration: Millis.optional(),
  scanStatus: GmailScanStatus.default('never'),
  lastScanAt: Millis.optional(),
  lastSyncAt: Millis.optional(),
  /** Set when scanStatus === 'error'. Human-readable, never contains tokens. */
  scanError: z.string().optional(),
});
export type GmailConnection = z.infer<typeof GmailConnectionSchema>;

export const NotificationPrefsSchema = z.object({
  push: z.boolean().default(true),
  email: z.boolean().default(true),
  /**
   * Minimum severity that triggers push/email. In-app alerts always appear.
   * 'material' keeps notifications conservative by default.
   */
  minSeverity: z.enum(['info', 'material', 'critical']).default('material'),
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
  onboardingComplete: z.boolean().default(false),
  createdAt: Millis,
  updatedAt: Millis,
});
export type User = z.infer<typeof UserSchema>;
