import { z } from 'zod';
import { Millis } from './common';

export const AlertSeverity = z.enum([
  /** FYI — in-app only by default. */
  'info',
  /** Materially affects the user's money/terms — default push+email threshold. */
  'material',
  /** Urgent (e.g. imminent renewal at a higher price). */
  'critical',
]);
export type AlertSeverity = z.infer<typeof AlertSeverity>;

export const AlertStatus = z.enum(['active', 'snoozed', 'dismissed', 'resolved']);
export type AlertStatus = z.infer<typeof AlertStatus>;

export const ChannelDelivery = z.enum(['pending', 'sent', 'failed', 'skipped']);
export type ChannelDelivery = z.infer<typeof ChannelDelivery>;

/**
 * The user-facing notification for an Impact. Stored at users/{uid}/alerts/{id}.
 * dedupeKey guarantees one alert per (user, changeEvent, relationship) no matter
 * how many times pipeline jobs are redelivered.
 */
export const AlertSchema = z.object({
  id: z.string(),
  userId: z.string(),
  impactId: z.string(),
  changeEventId: z.string(),
  relationshipId: z.string(),
  title: z.string(),
  body: z.string(),
  severity: AlertSeverity,
  status: AlertStatus.default('active'),
  read: z.boolean().default(false),
  snoozeUntil: Millis.optional(),
  channels: z
    .object({
      push: ChannelDelivery.default('pending'),
      email: ChannelDelivery.default('pending'),
    })
    .default({}),
  /** `${userId}:${changeEventId}:${relationshipId}` — unique per logical alert. */
  dedupeKey: z.string(),
  createdAt: Millis,
  updatedAt: Millis,
});
export type Alert = z.infer<typeof AlertSchema>;
