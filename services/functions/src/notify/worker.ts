import { onMessagePublished } from 'firebase-functions/v2/pubsub';
import {
  AlertSchema,
  ChangeEventSchema,
  ImpactSchema,
  RelationshipSchema,
  UserSchema,
  formatMoney,
  type Alert,
  type ChangeEventType,
} from '@affects-you/shared';
import {
  ALERT_EMAIL_FROM,
  APP_PUBLIC_URL,
  IMPACT_NOTIFY_MIN_CONFIDENCE,
  REGION,
  RESEND_API_KEY,
} from '../config';
import { audit } from '../lib/audit';
import { COL, db, now } from '../lib/firestore';
import { deterministicId } from '../lib/ids';
import { claimJob, completeJob, failJob, TOPICS } from '../lib/jobs';
import { log } from '../lib/logger';
import { sendAlertEmail } from './email';
import { sendPush } from './push';
import { meetsMinSeverity, severityFor } from './severity';

/**
 * Alert worker: Impact → Alert (+ push/email when it clears the bars).
 *
 * Conservative by design:
 *   - one alert per (user, changeEvent, relationship), forever (dedupeKey)
 *   - low-confidence impacts stay in-app only
 *   - severity must clear the user's own minSeverity for push/email
 *   - notification failures never fail the alert (channels marked 'failed')
 */
export const onAlertNotify = onMessagePublished(
  {
    topic: TOPICS.alertNotify,
    region: REGION,
    secrets: [RESEND_API_KEY],
    timeoutSeconds: 120,
    retry: false,
  },
  async (event) => {
    const { jobId, userId, impactId } = event.data.message.json as {
      jobId: string;
      userId: string;
      impactId: string;
    };
    if (!jobId || !userId || !impactId) return;
    if (!(await claimJob(jobId))) return;

    try {
      await processImpactAlert(userId, impactId);
      await completeJob(jobId);
    } catch (err) {
      const verdict = await failJob(jobId, err);
      if (verdict === 'retryable') throw err;
    }
  },
);

export async function processImpactAlert(userId: string, impactId: string): Promise<void> {
  const impactSnap = await db.collection(COL.impacts(userId)).doc(impactId).get();
  if (!impactSnap.exists) {
    log.warn('impact missing for alert', { userId, impactId });
    return;
  }
  const impactParsed = ImpactSchema.safeParse({ ...impactSnap.data(), id: impactId });
  if (!impactParsed.success) {
    log.error('impact failed validation', { impactId });
    return;
  }
  const impact = impactParsed.data;

  const dedupeKey = `${userId}:${impact.changeEventId}:${impact.relationshipId}`;
  const alertId = deterministicId('alert', dedupeKey);
  const existing = await db.collection(COL.alerts(userId)).doc(alertId).get();
  if (existing.exists) {
    log.info('alert already exists — deduped', { alertId });
    return;
  }

  // Context: event types for severity, relationship for renewal timing.
  const eventSnap = await db.collection(COL.changeEvents).doc(impact.changeEventId).get();
  const eventParsed = ChangeEventSchema.safeParse({
    ...eventSnap.data(),
    id: impact.changeEventId,
  });
  const eventTypes: ChangeEventType[] = eventParsed.success ? eventParsed.data.eventTypes : [];

  const relSnap = await db.collection(COL.relationships(userId)).doc(impact.relationshipId).get();
  const relParsed = RelationshipSchema.safeParse({
    ...relSnap.data(),
    id: impact.relationshipId,
  });
  const renewalDate = relParsed.success ? relParsed.data.renewalDate : undefined;

  const severity = severityFor({ ...impact, ...(renewalDate ? { renewalDate } : {}) }, eventTypes);

  const what = [impact.productName || impact.orgName, impact.planName].filter(Boolean).join(' ');
  const title = titleFor(impact.orgName, eventTypes, impact.deltaAmount);
  const bodyParts: string[] = [what];
  if (impact.deltaAmount !== undefined && impact.deltaPeriod) {
    bodyParts.push(
      `${formatMoney(impact.deltaAmount, impact.currency ?? 'USD', { signed: true })}/${periodWord(impact.deltaPeriod)}`,
    );
  }
  if (impact.effectiveDate) bodyParts.push(`effective ${impact.effectiveDate}`);
  const body = bodyParts.join(' · ');

  const t = now();
  const alert: Alert = AlertSchema.parse({
    id: alertId,
    userId,
    impactId,
    changeEventId: impact.changeEventId,
    relationshipId: impact.relationshipId,
    title,
    body,
    severity,
    status: 'active',
    read: false,
    channels: { push: 'pending', email: 'pending' },
    dedupeKey,
    createdAt: t,
    updatedAt: t,
  });

  const created = await db
    .collection(COL.alerts(userId))
    .doc(alertId)
    .create(alert)
    .then(() => true)
    .catch((err: { code?: number }) => {
      if (err.code === 6) return false;
      throw err;
    });
  if (!created) return;

  await audit('alert.created', { userId, alertId, impactId, severity });

  // Decide external notifications.
  const userSnap = await db.collection(COL.users).doc(userId).get();
  const userParsed = UserSchema.safeParse(userSnap.data());
  const user = userParsed.success ? userParsed.data : undefined;

  const confident = impact.confidence >= IMPACT_NOTIFY_MIN_CONFIDENCE;
  const minSeverity = user?.notifications.minSeverity ?? 'material';
  const clearsBar = confident && meetsMinSeverity(severity, minSeverity);

  let pushResult: 'sent' | 'failed' | 'skipped' = 'skipped';
  if (clearsBar && user && user.notifications.push && user.pushTokens.length > 0) {
    pushResult = await sendPush({
      uid: userId,
      tokens: user.pushTokens,
      title,
      body,
      alertId,
    });
  }

  let emailResult: 'sent' | 'failed' | 'skipped' = 'skipped';
  if (clearsBar && user && user.notifications.email) {
    emailResult = await sendAlertEmail({
      apiKey: RESEND_API_KEY.value(),
      from: ALERT_EMAIL_FROM.value(),
      to: user.email,
      title,
      body,
      reason: impact.reason,
      consequence: impact.consequence,
      appUrl: APP_PUBLIC_URL.value(),
      alertId,
    });
  }

  await db.collection(COL.alerts(userId)).doc(alertId).update({
    'channels.push': pushResult,
    'channels.email': emailResult,
    updatedAt: now(),
  });
  await audit('notification.sent', { userId, alertId, push: pushResult, email: emailResult });
  log.info('alert processed', { alertId, severity, push: pushResult, email: emailResult });
}

function titleFor(orgName: string, eventTypes: ChangeEventType[], deltaAmount?: number): string {
  if (eventTypes.includes('PRICE_CHANGE')) {
    if (deltaAmount !== undefined && deltaAmount < 0) return `${orgName} lowered your price`;
    return `${orgName} changed your pricing`;
  }
  if (eventTypes.includes('CANCELLATION_CHANGE'))
    return `${orgName} changed its cancellation policy`;
  if (eventTypes.includes('BILLING_CHANGE')) return `${orgName} changed how billing works`;
  if (eventTypes.includes('PLAN_CHANGE')) return `${orgName} changed its plans`;
  if (eventTypes.includes('FEATURE_REMOVED')) return `${orgName} removed something from your plan`;
  if (eventTypes.includes('FEATURE_ADDED')) return `${orgName} added something to your plan`;
  if (eventTypes.includes('TERMS_CHANGE')) return `${orgName} updated its terms`;
  return `${orgName} changed something that affects you`;
}

function periodWord(period: string): string {
  switch (period) {
    case 'weekly':
      return 'week';
    case 'monthly':
      return 'month';
    case 'quarterly':
      return 'quarter';
    case 'yearly':
      return 'year';
    default:
      return period;
  }
}
