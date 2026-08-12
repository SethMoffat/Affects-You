import { PolicyChangeSchema, type PolicyChange } from '@affects-you/shared';
import { changeEmailHtml } from '../email';

function makeChange(overrides: Partial<PolicyChange> = {}): PolicyChange {
  return PolicyChangeSchema.parse({
    id: 'pc_test',
    serviceId: 'spotify',
    serviceName: 'Spotify',
    policyKind: 'Privacy Policy',
    detectedAt: 1_700_000_000_000,
    whatChanged: 'It added new language about how location information may be collected.',
    whyItMatters: 'Spotify may now collect your location in more situations.',
    excerpts: [
      { before: 'We do not collect location data.', after: 'We may collect location data.' },
    ],
    diffStats: { addedLines: 3, removedLines: 1 },
    newVersionId: 'v2',
    status: 'published',
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    ...overrides,
  });
}

describe('changeEmailHtml', () => {
  it('contains the change content and deep link', () => {
    const html = changeEmailHtml({
      change: makeChange(),
      appUrl: 'https://app.affectsyou.example',
    });
    expect(html).toContain('Spotify changed its Privacy Policy');
    expect(html).toContain('location information may be collected');
    expect(html).toContain('Why you might care');
    expect(html).toContain('https://app.affectsyou.example/change/pc_test');
    expect(html).toContain('We do not collect location data.');
    expect(html).toContain('We may collect location data.');
  });

  it('omits the why section when empty', () => {
    const html = changeEmailHtml({
      change: makeChange({ whyItMatters: '' }),
      appUrl: 'https://app.example',
    });
    expect(html).not.toContain('Why you might care');
  });

  it('escapes HTML in model-derived values', () => {
    const html = changeEmailHtml({
      change: makeChange({
        serviceName: '<script>alert(1)</script>',
        whatChanged: 'a & b <img src=x>',
      }),
      appUrl: 'https://app.example',
    });
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('a &amp; b');
  });
});
