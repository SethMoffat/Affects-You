/**
 * Curated Organization Registry seed. This is deliberately a hand-maintained
 * list — Affects You monitors a curated set of official pages, not the open
 * internet. URLs are the companies' own pricing/terms/cancellation pages.
 */
export const REGISTRY = [
  {
    id: 'org_adobe',
    name: 'Adobe',
    aliases: ['Adobe Inc', 'Adobe Systems'],
    domains: ['adobe.com'],
    products: [
      {
        id: 'prod_creative_cloud',
        name: 'Creative Cloud',
        aliases: ['Creative Cloud All Apps', 'CC All Apps'],
        plans: [
          { id: 'individual', name: 'Individual', aliases: ['All Apps Individual'] },
          { id: 'photography', name: 'Photography', aliases: ['Photography Plan'] },
          { id: 'students', name: 'Students and Teachers', aliases: ['Student', 'Education'] },
          { id: 'teams', name: 'Teams', aliases: ['Business'] },
        ],
      },
      { id: 'prod_photoshop', name: 'Photoshop', aliases: [], plans: [] },
      {
        id: 'prod_acrobat',
        name: 'Acrobat',
        aliases: ['Acrobat Pro', 'Acrobat Standard'],
        plans: [],
      },
    ],
    sources: [
      {
        id: 'src_adobe_cc_pricing',
        productId: 'prod_creative_cloud',
        label: 'Creative Cloud plans & pricing',
        url: 'https://www.adobe.com/creativecloud/plans.html',
        kind: 'pricing',
      },
      {
        id: 'src_adobe_terms',
        label: 'Subscription terms',
        url: 'https://www.adobe.com/legal/subscription-terms.html',
        kind: 'terms',
      },
      {
        id: 'src_adobe_cancel',
        label: 'Cancellation policy',
        url: 'https://helpx.adobe.com/manage-account/using/cancel-subscription.html',
        kind: 'cancellation',
      },
    ],
  },
  {
    id: 'org_spotify',
    name: 'Spotify',
    aliases: ['Spotify AB', 'Spotify USA'],
    domains: ['spotify.com'],
    products: [
      {
        id: 'prod_premium',
        name: 'Premium',
        aliases: ['Spotify Premium'],
        plans: [
          { id: 'individual', name: 'Individual', aliases: ['Premium Individual'] },
          { id: 'duo', name: 'Duo', aliases: ['Premium Duo'] },
          { id: 'family', name: 'Family', aliases: ['Premium Family'] },
          { id: 'student', name: 'Student', aliases: ['Premium Student'] },
        ],
      },
    ],
    sources: [
      {
        id: 'src_spotify_pricing',
        productId: 'prod_premium',
        label: 'Premium plans',
        url: 'https://www.spotify.com/us/premium/',
        kind: 'pricing',
      },
      {
        id: 'src_spotify_terms',
        label: 'Terms of use',
        url: 'https://www.spotify.com/us/legal/end-user-agreement/',
        kind: 'terms',
      },
    ],
  },
  {
    id: 'org_github',
    name: 'GitHub',
    aliases: ['GitHub Inc'],
    domains: ['github.com'],
    products: [
      {
        id: 'prod_copilot',
        name: 'Copilot',
        aliases: ['GitHub Copilot'],
        plans: [
          { id: 'pro', name: 'Pro', aliases: ['Copilot Pro'] },
          { id: 'pro_plus', name: 'Pro+', aliases: ['Copilot Pro+'] },
          { id: 'business', name: 'Business', aliases: ['Copilot Business'] },
        ],
      },
      {
        id: 'prod_github',
        name: 'GitHub',
        aliases: [],
        plans: [
          { id: 'pro', name: 'Pro', aliases: [] },
          { id: 'team', name: 'Team', aliases: [] },
        ],
      },
    ],
    sources: [
      {
        id: 'src_github_copilot_pricing',
        productId: 'prod_copilot',
        label: 'Copilot plans',
        url: 'https://github.com/features/copilot/plans',
        kind: 'pricing',
      },
      {
        id: 'src_github_pricing',
        label: 'GitHub pricing',
        url: 'https://github.com/pricing',
        kind: 'pricing',
      },
      {
        id: 'src_github_terms',
        label: 'Terms of service',
        url: 'https://docs.github.com/en/site-policy/github-terms/github-terms-of-service',
        kind: 'terms',
      },
    ],
  },
  {
    id: 'org_netflix',
    name: 'Netflix',
    aliases: ['Netflix Inc'],
    domains: ['netflix.com'],
    products: [
      {
        id: 'prod_netflix',
        name: 'Netflix',
        aliases: [],
        plans: [
          {
            id: 'standard_ads',
            name: 'Standard with ads',
            aliases: ['Basic with ads', 'Ads plan'],
          },
          { id: 'standard', name: 'Standard', aliases: [] },
          { id: 'premium', name: 'Premium', aliases: ['4K'] },
        ],
      },
    ],
    sources: [
      {
        id: 'src_netflix_plans',
        productId: 'prod_netflix',
        label: 'Plans & pricing',
        url: 'https://help.netflix.com/en/node/24926',
        kind: 'pricing',
      },
      {
        id: 'src_netflix_terms',
        label: 'Terms of use',
        url: 'https://help.netflix.com/legal/termsofuse',
        kind: 'terms',
      },
    ],
  },
  {
    id: 'org_apple',
    name: 'Apple',
    aliases: ['Apple Inc', 'iTunes'],
    domains: ['apple.com', 'itunes.com'],
    products: [
      {
        id: 'prod_icloud',
        name: 'iCloud+',
        aliases: ['iCloud'],
        plans: [
          { id: '50gb', name: '50GB', aliases: [] },
          { id: '200gb', name: '200GB', aliases: [] },
          { id: '2tb', name: '2TB', aliases: [] },
        ],
      },
      {
        id: 'prod_apple_one',
        name: 'Apple One',
        aliases: [],
        plans: [
          { id: 'individual', name: 'Individual', aliases: [] },
          { id: 'family', name: 'Family', aliases: [] },
          { id: 'premier', name: 'Premier', aliases: [] },
        ],
      },
      { id: 'prod_apple_music', name: 'Apple Music', aliases: [], plans: [] },
      { id: 'prod_apple_tv', name: 'Apple TV+', aliases: ['Apple TV Plus'], plans: [] },
    ],
    sources: [
      {
        id: 'src_icloud_pricing',
        productId: 'prod_icloud',
        label: 'iCloud+ plans & pricing',
        url: 'https://support.apple.com/en-us/108047',
        kind: 'pricing',
      },
      {
        id: 'src_apple_media_terms',
        label: 'Media services terms',
        url: 'https://www.apple.com/legal/internet-services/itunes/us/terms.html',
        kind: 'terms',
      },
    ],
  },
  {
    id: 'org_google',
    name: 'Google',
    aliases: ['Google LLC', 'Alphabet'],
    domains: ['google.com', 'youtube.com'],
    products: [
      {
        id: 'prod_google_one',
        name: 'Google One',
        aliases: ['Google One AI Premium'],
        plans: [
          { id: 'basic', name: 'Basic', aliases: ['100GB'] },
          { id: 'premium', name: 'Premium', aliases: ['2TB'] },
          { id: 'ai_premium', name: 'AI Premium', aliases: ['Gemini Advanced'] },
        ],
      },
      {
        id: 'prod_youtube_premium',
        name: 'YouTube Premium',
        aliases: ['YouTube Red'],
        plans: [
          { id: 'individual', name: 'Individual', aliases: [] },
          { id: 'family', name: 'Family', aliases: [] },
          { id: 'student', name: 'Student', aliases: [] },
        ],
      },
    ],
    sources: [
      {
        id: 'src_google_one_plans',
        productId: 'prod_google_one',
        label: 'Google One plans',
        url: 'https://one.google.com/about/plans',
        kind: 'pricing',
      },
      {
        id: 'src_youtube_premium',
        productId: 'prod_youtube_premium',
        label: 'YouTube Premium',
        url: 'https://www.youtube.com/premium',
        kind: 'pricing',
      },
    ],
  },
  {
    id: 'org_amazon',
    name: 'Amazon',
    aliases: ['Amazon.com', 'Amazon Digital Services'],
    domains: ['amazon.com'],
    products: [
      {
        id: 'prod_prime',
        name: 'Prime',
        aliases: ['Amazon Prime'],
        plans: [
          { id: 'monthly', name: 'Monthly', aliases: [] },
          { id: 'annual', name: 'Annual', aliases: [] },
        ],
      },
    ],
    sources: [
      {
        id: 'src_prime_pricing',
        productId: 'prod_prime',
        label: 'Prime membership',
        url: 'https://www.amazon.com/gp/help/customer/display.html?nodeId=G34EUPKVMYFW8N2U',
        kind: 'pricing',
      },
    ],
  },
  {
    id: 'org_microsoft',
    name: 'Microsoft',
    aliases: ['Microsoft Corporation', 'MSFT'],
    domains: ['microsoft.com', 'office.com'],
    products: [
      {
        id: 'prod_m365',
        name: 'Microsoft 365',
        aliases: ['Office 365', 'M365'],
        plans: [
          { id: 'personal', name: 'Personal', aliases: [] },
          { id: 'family', name: 'Family', aliases: ['Home'] },
        ],
      },
    ],
    sources: [
      {
        id: 'src_m365_pricing',
        productId: 'prod_m365',
        label: 'Microsoft 365 plans',
        url: 'https://www.microsoft.com/en-us/microsoft-365/buy/compare-all-microsoft-365-products',
        kind: 'pricing',
      },
    ],
  },
  {
    id: 'org_openai',
    name: 'OpenAI',
    aliases: ['OpenAI LLC', 'ChatGPT'],
    domains: ['openai.com', 'chatgpt.com'],
    products: [
      {
        id: 'prod_chatgpt',
        name: 'ChatGPT',
        aliases: [],
        plans: [
          { id: 'plus', name: 'Plus', aliases: ['ChatGPT Plus'] },
          { id: 'pro', name: 'Pro', aliases: ['ChatGPT Pro'] },
        ],
      },
    ],
    sources: [
      {
        id: 'src_chatgpt_pricing',
        productId: 'prod_chatgpt',
        label: 'ChatGPT pricing',
        url: 'https://openai.com/chatgpt/pricing/',
        kind: 'pricing',
      },
    ],
  },
  {
    id: 'org_dropbox',
    name: 'Dropbox',
    aliases: ['Dropbox Inc'],
    domains: ['dropbox.com'],
    products: [
      {
        id: 'prod_dropbox',
        name: 'Dropbox',
        aliases: [],
        plans: [
          { id: 'plus', name: 'Plus', aliases: [] },
          { id: 'essentials', name: 'Essentials', aliases: ['Professional'] },
          { id: 'family', name: 'Family', aliases: [] },
        ],
      },
    ],
    sources: [
      {
        id: 'src_dropbox_plans',
        productId: 'prod_dropbox',
        label: 'Dropbox plans',
        url: 'https://www.dropbox.com/plans',
        kind: 'pricing',
      },
    ],
  },
  {
    id: 'org_notion',
    name: 'Notion',
    aliases: ['Notion Labs'],
    domains: ['notion.so', 'notion.com'],
    products: [
      {
        id: 'prod_notion',
        name: 'Notion',
        aliases: [],
        plans: [
          { id: 'plus', name: 'Plus', aliases: ['Personal Pro'] },
          { id: 'business', name: 'Business', aliases: [] },
          { id: 'ai', name: 'Notion AI', aliases: [] },
        ],
      },
    ],
    sources: [
      {
        id: 'src_notion_pricing',
        productId: 'prod_notion',
        label: 'Notion pricing',
        url: 'https://www.notion.com/pricing',
        kind: 'pricing',
      },
    ],
  },
  {
    id: 'org_figma',
    name: 'Figma',
    aliases: ['Figma Inc'],
    domains: ['figma.com'],
    products: [
      {
        id: 'prod_figma',
        name: 'Figma',
        aliases: [],
        plans: [
          { id: 'professional', name: 'Professional', aliases: ['Figma Professional'] },
          { id: 'organization', name: 'Organization', aliases: [] },
        ],
      },
    ],
    sources: [
      {
        id: 'src_figma_pricing',
        productId: 'prod_figma',
        label: 'Figma pricing',
        url: 'https://www.figma.com/pricing/',
        kind: 'pricing',
      },
    ],
  },
];
