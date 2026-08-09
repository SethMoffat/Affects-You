import { render } from '@testing-library/react-native';

import { formatRenewal, RelationshipCard, statusLabel } from '../relationship-card';
import type { RelationshipDoc } from '../use-relationships';

const rel = (overrides: Partial<RelationshipDoc> = {}): RelationshipDoc => ({
  id: 'r1',
  orgName: 'Adobe',
  productName: 'Creative Cloud',
  planName: 'Individual',
  orgKey: 'adobe',
  productKey: 'creative cloud',
  planKey: 'individual',
  price: 59.99,
  currency: 'USD',
  billingPeriod: 'monthly',
  renewalDate: '2026-11-12',
  status: 'confirmed',
  confidence: 1,
  source: 'gmail',
  createdAt: 1,
  updatedAt: 1,
  ...overrides,
});

describe('RelationshipCard', () => {
  it('renders the example card: org, product·plan, price, renewal, status', async () => {
    const view = await render(<RelationshipCard relationship={rel()} />);
    expect(view.getByText('Adobe')).toBeTruthy();
    expect(view.getByText('Creative Cloud · Individual')).toBeTruthy();
    expect(view.getByText('$59.99/month')).toBeTruthy();
    expect(view.getByText('Renews November 12')).toBeTruthy();
    expect(view.getByText('Confirmed')).toBeTruthy();
  });

  it('handles minimal manual entries without crashing', async () => {
    const view = await render(
      <RelationshipCard
        relationship={rel({
          productName: '',
          planName: '',
          price: undefined,
          renewalDate: undefined,
          status: 'needs_review',
        })}
      />,
    );
    expect(view.getByText('Adobe')).toBeTruthy();
    expect(view.getByText('Needs review')).toBeTruthy();
  });
});

describe('statusLabel', () => {
  it('maps every status to consumer language', () => {
    expect(statusLabel('confirmed')).toBe('Confirmed');
    expect(statusLabel('likely')).toBe('Likely');
    expect(statusLabel('needs_review')).toBe('Needs review');
    expect(statusLabel('paused')).toBe('Paused');
    expect(statusLabel('rejected')).toBe('Removed');
  });
});

describe('formatRenewal', () => {
  it('formats ISO dates and rejects junk', () => {
    expect(formatRenewal('2026-11-12')).toContain('November');
    expect(formatRenewal('not-a-date')).toBeUndefined();
    expect(formatRenewal(undefined)).toBeUndefined();
  });
});
