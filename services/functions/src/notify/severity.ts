import type { AlertSeverity, ChangeEventType, Impact } from '@affects-you/shared';

/**
 * Severity policy — pure and conservative.
 *
 *   critical: money going up AND the user's renewal is imminent
 *   material: money/rights actually change for this user
 *   info:     everything else worth showing (never pushed by default)
 */
export function severityFor(
  impact: Pick<Impact, 'deltaAmount' | 'deltaAnnual' | 'effectiveDate'> & {
    renewalDate?: string;
  },
  eventTypes: ChangeEventType[],
): AlertSeverity {
  const costIncreases = (impact.deltaAmount ?? 0) > 0;
  const rightsChange =
    eventTypes.includes('CANCELLATION_CHANGE') || eventTypes.includes('FEATURE_REMOVED');

  if (costIncreases && impact.effectiveDate && impact.renewalDate) {
    // Renewal within ~30 days after the change takes effect = act soon.
    const effective = Date.parse(`${impact.effectiveDate}T00:00:00Z`);
    const renewal = Date.parse(`${impact.renewalDate}T00:00:00Z`);
    const window = 30 * 24 * 3_600_000;
    if (renewal >= effective && renewal - effective <= window) {
      return 'critical';
    }
  }

  if (costIncreases || rightsChange) return 'material';
  if (eventTypes.includes('PRICE_CHANGE') || eventTypes.includes('BILLING_CHANGE')) {
    // Price/billing changed but the user's cost isn't going up (or unknown).
    return 'material';
  }
  if (eventTypes.includes('TERMS_CHANGE') || eventTypes.includes('SERVICE_CHANGE')) {
    return 'info';
  }
  return 'info';
}

const SEVERITY_RANK: Record<AlertSeverity, number> = { info: 0, material: 1, critical: 2 };

/** Does this severity clear the user's notification bar? */
export function meetsMinSeverity(severity: AlertSeverity, min: AlertSeverity): boolean {
  return SEVERITY_RANK[severity] >= SEVERITY_RANK[min];
}
