import {
  assessLifecycle,
  hasRecentBillingActivity,
  isCancellationEvidence,
  lifecycleReasonLabel,
  unionEvidence,
} from '../lifecycle';
import type { RelationshipEvidence } from '../models/relationship';

const DAY = 24 * 3_600_000;
const NOW = Date.parse('2026-08-09T00:00:00Z');

const ev = (
  daysAgo: number,
  overrides: Partial<RelationshipEvidence> = {},
): RelationshipEvidence => ({
  gmailMessageId: `m-${daysAgo}-${overrides.kind ?? 'receipt'}`,
  snippetHash: 'h',
  extractedAt: NOW,
  messageDate: NOW - daysAgo * DAY,
  kind: 'receipt',
  ...overrides,
});

describe('assessLifecycle', () => {
  it('fresh monthly receipts → active', () => {
    const result = assessLifecycle({
      evidence: [ev(10), ev(40), ev(70)],
      billingPeriod: 'monthly',
      now: NOW,
    });
    expect(result.state).toBe('active');
  });

  it('monthly with no receipts for >90 days → ended (stale)', () => {
    const result = assessLifecycle({
      evidence: [ev(200), ev(230), ev(260)],
      billingPeriod: 'monthly',
      now: NOW,
    });
    expect(result).toMatchObject({ state: 'ended', reason: 'stale_evidence' });
  });

  it('cancellation email newer than receipts → ended, even when recent', () => {
    const result = assessLifecycle({
      evidence: [ev(5, { kind: 'cancellation' }), ev(20), ev(50)],
      billingPeriod: 'monthly',
      now: NOW,
    });
    expect(result).toMatchObject({ state: 'ended', reason: 'cancellation_email' });
  });

  it('receipts after a cancellation → resubscribed → active', () => {
    const result = assessLifecycle({
      evidence: [ev(10), ev(60, { kind: 'cancellation' }), ev(90)],
      billingPeriod: 'monthly',
      now: NOW,
    });
    expect(result.state).toBe('active');
  });

  it('a future renewal date keeps quiet subscriptions active', () => {
    const result = assessLifecycle({
      evidence: [ev(200)],
      billingPeriod: 'monthly',
      renewalDate: '2026-09-15',
      now: NOW,
    });
    expect(result.state).toBe('active');
  });

  it('yearly subscriptions are never called stale inside a 1-year window', () => {
    const result = assessLifecycle({
      evidence: [ev(340)],
      billingPeriod: 'yearly',
      now: NOW,
    });
    expect(result.state).toBe('active');
  });

  it('one-time purchases are never stale', () => {
    expect(
      assessLifecycle({ evidence: [ev(300)], billingPeriod: 'one_time', now: NOW }).state,
    ).toBe('active');
  });

  it('unknown cadence gets extra slack (120 days)', () => {
    expect(assessLifecycle({ evidence: [ev(100)], billingPeriod: 'unknown', now: NOW }).state).toBe(
      'active',
    );
    expect(assessLifecycle({ evidence: [ev(150)], billingPeriod: 'unknown', now: NOW }).state).toBe(
      'ended',
    );
  });

  it('no dated evidence → active (never guess ended from nothing)', () => {
    expect(assessLifecycle({ evidence: [], billingPeriod: 'monthly', now: NOW }).state).toBe(
      'active',
    );
  });
});

describe('isCancellationEvidence', () => {
  it('trusts the extracted kind first', () => {
    expect(isCancellationEvidence(ev(1, { kind: 'cancellation' }))).toBe(true);
    expect(isCancellationEvidence(ev(1, { kind: 'receipt', subject: 'Order canceled' }))).toBe(
      false,
    );
  });

  it('falls back to subject heuristics for legacy evidence without kind', () => {
    const legacy = { ...ev(1), kind: undefined };
    expect(
      isCancellationEvidence({ ...legacy, subject: 'Your subscription has been canceled' }),
    ).toBe(true);
    expect(isCancellationEvidence({ ...legacy, subject: 'Sorry to see you go' })).toBe(true);
    expect(isCancellationEvidence({ ...legacy, subject: 'Your receipt from Spotify' })).toBe(false);
  });
});

describe('lifecycleReasonLabel', () => {
  it('describes each ended reason and stays quiet for active', () => {
    expect(lifecycleReasonLabel({ state: 'ended', reason: 'cancellation_email' })).toBe(
      'Cancellation email found',
    );
    expect(
      lifecycleReasonLabel({ state: 'ended', reason: 'stale_evidence', lastSeen: NOW - 200 * DAY }),
    ).toContain('No billing emails since');
    expect(lifecycleReasonLabel({ state: 'active' })).toBeUndefined();
  });
});

describe('trial-ended subjects are not cancellations (review finding)', () => {
  it('never treats trial expiry as a cancellation — paid usually just started', () => {
    const legacy = { ...ev(2), kind: undefined };
    expect(isCancellationEvidence({ ...legacy, subject: 'Your free trial has ended' })).toBe(false);
    expect(
      isCancellationEvidence({ ...legacy, subject: 'Trial expired — your subscription begins' }),
    ).toBe(false);
  });

  it('an explicitly-classified kind always wins over subject text', () => {
    expect(
      isCancellationEvidence(ev(1, { kind: 'receipt', subject: 'Subscription canceled' })),
    ).toBe(false);
  });
});

describe('unionEvidence', () => {
  it('merges by message id with fresh entries winning', () => {
    const stored = [ev(10, { gmailMessageId: 'a', kind: undefined })];
    const fresh = [
      ev(10, { gmailMessageId: 'a', kind: 'cancellation' }),
      ev(5, { gmailMessageId: 'b' }),
    ];
    const union = unionEvidence(stored, fresh);
    expect(union).toHaveLength(2);
    expect(union.find((e) => e.gmailMessageId === 'a')!.kind).toBe('cancellation');
  });
});

describe('hasRecentBillingActivity', () => {
  const WINDOW = 45 * DAY;

  it('true for a receipt inside the window', () => {
    expect(hasRecentBillingActivity([ev(20)], NOW, WINDOW)).toBe(true);
  });

  it('false for receipts outside the window', () => {
    expect(hasRecentBillingActivity([ev(60)], NOW, WINDOW)).toBe(false);
  });

  it('a recent cancellation is not billing activity', () => {
    expect(hasRecentBillingActivity([ev(5, { kind: 'cancellation' })], NOW, WINDOW)).toBe(false);
  });

  it('legacy kind-less evidence counts unless it reads like a cancellation', () => {
    const legacy = ev(10);
    delete (legacy as { kind?: string }).kind;
    expect(hasRecentBillingActivity([legacy], NOW, WINDOW)).toBe(true);
    const legacyCancel = ev(10, { subject: 'Your membership has ended' });
    delete (legacyCancel as { kind?: string }).kind;
    expect(hasRecentBillingActivity([legacyCancel], NOW, WINDOW)).toBe(false);
  });
});
