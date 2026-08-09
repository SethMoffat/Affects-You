/**
 * The simulated service universe: a mix of popular providers (shared by many
 * users, most in the Organization Registry) and long-tail services (mostly
 * NOT in the registry, exercising raw orgKey matching). Prices, currencies,
 * cadences, and countries vary deliberately.
 */

export interface CatalogPlan {
  name: string;
  /** Alternate spellings emails use — exercises folding/dedupe. */
  variants?: string[];
  price: number;
  currency: string;
  period: 'weekly' | 'monthly' | 'quarterly' | 'yearly';
}

export interface CatalogProduct {
  name: string;
  /** '' = the org itself is the product (most consumer subs). */
  aliases?: string[];
  plans: CatalogPlan[];
}

export interface CatalogOrg {
  key: string; // stable id-ish slug for the sim
  name: string;
  emailNames?: string[]; // org-name variants appearing in emails
  domain: string;
  aliases?: string[];
  inRegistry: boolean;
  weight: number; // popularity for sampling
  products: CatalogProduct[];
  /** Geo focus: relationships for this org get this country sometimes. */
  countries?: string[];
}

const m = (
  name: string,
  price: number,
  currency = 'USD',
  period: CatalogPlan['period'] = 'monthly',
  variants?: string[],
): CatalogPlan => ({ name, price, currency, period, ...(variants ? { variants } : {}) });

export const CATALOG: CatalogOrg[] = [
  {
    key: 'adobe',
    name: 'Adobe',
    domain: 'adobe.com',
    aliases: ['Adobe Inc', 'Adobe Systems'],
    inRegistry: true,
    weight: 30,
    products: [
      {
        name: 'Creative Cloud',
        aliases: ['Creative Cloud All Apps'],
        plans: [m('Individual', 59.99), m('Teams', 89.99), m('Photography', 19.99)],
      },
    ],
  },
  {
    key: 'spotify',
    name: 'Spotify',
    emailNames: ['Spotify', 'Spotify AB'],
    domain: 'spotify.com',
    inRegistry: true,
    weight: 40,
    products: [
      {
        name: '',
        plans: [
          m('Premium Individual', 11.99, 'USD', 'monthly', ['Premium']),
          m('Premium Duo', 16.99),
          m('Premium Family', 19.99),
          m('Premium Student', 5.99),
        ],
      },
    ],
  },
  {
    key: 'github',
    name: 'GitHub',
    domain: 'github.com',
    inRegistry: true,
    weight: 25,
    products: [
      { name: 'Copilot', plans: [m('Pro', 10), m('Business', 19)] },
      { name: '', plans: [m('Pro', 4)] },
    ],
  },
  {
    key: 'netflix',
    name: 'Netflix',
    domain: 'netflix.com',
    inRegistry: true,
    weight: 40,
    products: [
      {
        name: '',
        plans: [m('Standard', 15.49), m('Premium', 22.99), m('Standard with ads', 6.99)],
      },
    ],
  },
  {
    key: 'canva',
    name: 'Canva',
    domain: 'canva.com',
    inRegistry: true,
    weight: 20,
    products: [{ name: '', plans: [m('Pro', 12.99), m('Teams', 14.99)] }],
  },
  {
    key: 'anthropic',
    name: 'Anthropic',
    domain: 'anthropic.com',
    inRegistry: true,
    weight: 18,
    products: [{ name: 'Claude', plans: [m('Pro', 20), m('Max', 100)] }],
  },
  {
    key: 'google',
    name: 'Google',
    domain: 'google.com',
    inRegistry: true,
    weight: 30,
    products: [
      { name: 'Google One', aliases: ['One'], plans: [m('100 GB', 1.99), m('2 TB', 9.99)] },
      { name: 'YouTube Premium', plans: [m('Individual', 13.99), m('Family', 22.99)] },
    ],
  },
  {
    key: 'microsoft',
    name: 'Microsoft',
    domain: 'microsoft.com',
    inRegistry: true,
    weight: 25,
    products: [
      { name: 'Microsoft 365', plans: [m('Personal', 6.99), m('Family', 9.99)] },
      { name: 'Xbox Game Pass', plans: [m('Ultimate', 19.99), m('Core', 9.99)] },
    ],
  },
  {
    key: 'amazon',
    name: 'Amazon',
    domain: 'amazon.com',
    inRegistry: true,
    weight: 35,
    products: [
      { name: 'Prime', plans: [m('Monthly', 14.99), m('Annual', 139, 'USD', 'yearly')] },
      { name: 'Kindle Unlimited', plans: [m('', 11.99)] },
      { name: 'Audible', plans: [m('Premium Plus', 14.95)] },
    ],
  },
  {
    key: 'disney',
    name: 'Disney',
    emailNames: ['Disney+', 'Disney Plus'],
    domain: 'disneyplus.com',
    aliases: ['Disney+', 'Disney Plus'],
    inRegistry: true,
    weight: 22,
    products: [{ name: '', plans: [m('Standard', 9.99), m('Premium', 15.99)] }],
  },
  {
    key: 'apple',
    name: 'Apple',
    domain: 'apple.com',
    inRegistry: true,
    weight: 30,
    products: [
      { name: 'iCloud+', plans: [m('50GB', 0.99), m('200GB', 2.99), m('2TB', 10.99)] },
      { name: 'Apple Music', plans: [m('Individual', 10.99), m('Family', 16.99)] },
    ],
  },
  {
    key: 'dropbox',
    name: 'Dropbox',
    domain: 'dropbox.com',
    inRegistry: true,
    weight: 15,
    products: [{ name: '', plans: [m('Plus', 11.99), m('Professional', 19.99)] }],
  },
  {
    key: 'notion',
    name: 'Notion',
    domain: 'notion.so',
    inRegistry: true,
    weight: 15,
    products: [{ name: '', plans: [m('Plus', 10), m('Business', 15)] }],
  },
  {
    key: 'figma',
    name: 'Figma',
    domain: 'figma.com',
    inRegistry: true,
    weight: 12,
    products: [{ name: '', plans: [m('Professional', 15), m('Organization', 45)] }],
  },
  {
    key: 'openai',
    name: 'OpenAI',
    domain: 'openai.com',
    inRegistry: true,
    weight: 20,
    products: [{ name: 'ChatGPT', plans: [m('Plus', 20)] }],
  },
  {
    key: 'nytimes',
    name: 'The New York Times',
    emailNames: ['The New York Times', 'NYTimes'],
    domain: 'nytimes.com',
    aliases: ['NYTimes', 'NY Times'],
    inRegistry: true,
    weight: 12,
    products: [{ name: '', plans: [m('All Access', 25, 'USD', 'monthly')] }],
  },
  {
    key: 'duolingo',
    name: 'Duolingo',
    domain: 'duolingo.com',
    inRegistry: true,
    weight: 12,
    products: [{ name: '', plans: [m('Super', 12.99), m('Max', 29.99)] }],
  },
  {
    key: 'nordvpn',
    name: 'NordVPN',
    domain: 'nordvpn.com',
    inRegistry: true,
    weight: 10,
    products: [{ name: '', plans: [m('Standard', 12.99), m('Complete', 14.99)] }],
  },
  {
    key: 'onepassword',
    name: '1Password',
    domain: '1password.com',
    inRegistry: true,
    weight: 10,
    products: [{ name: '', plans: [m('Individual', 2.99), m('Families', 4.99)] }],
  },
  {
    key: 'hulu',
    name: 'Hulu',
    domain: 'hulu.com',
    inRegistry: true,
    weight: 15,
    products: [{ name: '', plans: [m('With Ads', 9.99), m('No Ads', 18.99)] }],
  },
  // ---- Long tail (mostly NOT in the registry) ----
  {
    key: 'fastmail',
    name: 'Fastmail',
    domain: 'fastmail.com',
    inRegistry: false,
    weight: 4,
    products: [{ name: '', plans: [m('Standard', 5)] }],
  },
  {
    key: 'todoist',
    name: 'Todoist',
    domain: 'todoist.com',
    inRegistry: false,
    weight: 4,
    products: [{ name: '', plans: [m('Pro', 4), m('Business', 6)] }],
  },
  {
    key: 'readwise',
    name: 'Readwise',
    domain: 'readwise.io',
    inRegistry: false,
    weight: 3,
    products: [{ name: '', plans: [m('Full', 12.99)] }],
  },
  {
    key: 'kagi',
    name: 'Kagi',
    domain: 'kagi.com',
    inRegistry: false,
    weight: 3,
    products: [{ name: '', plans: [m('Professional', 10)] }],
  },
  {
    key: 'tailscale',
    name: 'Tailscale',
    domain: 'tailscale.com',
    inRegistry: false,
    weight: 3,
    products: [{ name: '', plans: [m('Personal', 0), m('Starter', 6)] }],
  },
  {
    key: 'mubi',
    name: 'MUBI',
    domain: 'mubi.com',
    inRegistry: false,
    weight: 3,
    countries: ['GB', 'DE'],
    products: [{ name: '', plans: [m('Standard', 12.99, 'GBP')] }],
  },
  {
    key: 'zwift',
    name: 'Zwift',
    domain: 'zwift.com',
    inRegistry: false,
    weight: 3,
    products: [{ name: '', plans: [m('Membership', 19.99)] }],
  },
  {
    key: 'linear',
    name: 'Linear',
    domain: 'linear.app',
    inRegistry: false,
    weight: 3,
    products: [{ name: '', plans: [m('Basic', 8), m('Business', 14)] }],
  },
  {
    key: 'raycast',
    name: 'Raycast',
    domain: 'raycast.com',
    inRegistry: false,
    weight: 3,
    products: [{ name: '', plans: [m('Pro', 8)] }],
  },
  {
    key: 'backblaze',
    name: 'Backblaze',
    domain: 'backblaze.com',
    inRegistry: false,
    weight: 3,
    products: [{ name: '', plans: [m('Computer Backup', 9, 'USD', 'monthly')] }],
  },
  {
    key: 'hetzner',
    name: 'Hetzner',
    domain: 'hetzner.com',
    inRegistry: false,
    weight: 3,
    countries: ['DE'],
    products: [{ name: 'Cloud', plans: [m('CX22', 4.51, 'EUR')] }],
  },
  {
    key: 'ironworks',
    name: 'Ironworks Gym',
    domain: 'ironworksgym.de',
    inRegistry: false,
    weight: 2,
    countries: ['DE'],
    products: [{ name: '', plans: [m('Membership', 39.9, 'EUR')] }],
  },
  {
    key: 'overcast',
    name: 'Overcast',
    domain: 'overcast.fm',
    inRegistry: false,
    weight: 2,
    products: [{ name: '', plans: [m('Premium', 9.99, 'USD', 'yearly')] }],
  },
  {
    key: 'feedbin',
    name: 'Feedbin',
    domain: 'feedbin.com',
    inRegistry: false,
    weight: 2,
    products: [{ name: '', plans: [m('', 5)] }],
  },
  {
    key: 'thedispatch',
    name: 'The Dispatch',
    domain: 'thedispatch.com',
    inRegistry: false,
    weight: 2,
    products: [{ name: '', plans: [m('Member', 10)] }],
  },
  {
    key: 'patreon-artmonthly',
    name: 'Art Monthly Studio',
    domain: 'patreon.com',
    inRegistry: false,
    weight: 2,
    products: [{ name: '', plans: [m('Supporter', 5)] }],
  },
  {
    key: 'strava',
    name: 'Strava',
    domain: 'strava.com',
    inRegistry: false,
    weight: 6,
    products: [{ name: '', plans: [m('Subscription', 11.99)] }],
  },
  {
    key: 'economist',
    name: 'The Economist',
    domain: 'economist.com',
    inRegistry: false,
    weight: 4,
    countries: ['GB'],
    products: [{ name: '', plans: [m('Digital', 16.9, 'GBP', 'quarterly')] }],
  },
];

export const orgByKey = new Map(CATALOG.map((o) => [o.key, o]));

/** Radar scenario assignments: org key -> scenario id (see sim). */
export const RADAR_SCENARIOS: Record<string, string> = {
  adobe: 'price_increase_plan', // Individual +$10 — affects only that plan
  spotify: 'price_increase_all', // all plans +$1
  netflix: 'price_decrease', // Premium -$3
  github: 'feature_removed_tier', // Copilot Pro loses something
  canva: 'new_customers_only', // increase, existing customers keep price
  anthropic: 'billing_policy', // billing change, all plans
  google: 'tos_nonmaterial', // ToS shuffle, not material
  microsoft: 'country_specific', // DE-only increase
  amazon: 'effective_after_renewal', // increase effective in the future
  disney: 'cosmetic', // markup-only edit
  apple: 'unchanged', // identical content
  dropbox: 'outage', // repeated fetch failures
  notion: 'malformed_html', // broken markup
  figma: 'malformed_ai', // model returns garbage
  openai: 'slow_timeout', // fetch timeout
};
