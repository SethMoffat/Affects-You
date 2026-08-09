import { RadarAnalysisSchema, type RadarAnalysis } from '@affects-you/shared';
import { generateStructured } from '../lib/gemini';

/**
 * Analyze ONLY the changed sections of a monitored page with Gemini.
 * Output is schema-validated; malformed output yields undefined and the
 * change is routed to admin review — never trusted, never dropped silently.
 */

export function buildRadarPrompt(input: {
  orgName: string;
  productName?: string;
  sourceKind: string;
  sourceLabel: string;
  url: string;
  diffExcerpt: string;
}): string {
  return `You analyze a change detected on a company's official ${input.sourceKind} page.

Context:
- Organization: ${input.orgName}
- Product: ${input.productName ?? 'unspecified'}
- Page: ${input.sourceLabel} (${input.url})

Below is a line diff of the MEANINGFUL TEXT of the page.
Lines starting with [-] were removed, [+] were added, indented lines are unchanged context.

Diff:
"""
${input.diffExcerpt}
"""

Decide whether this change MATERIALLY affects paying consumers: pricing, plans,
billing practices, cancellation rights, features, or terms that change what
users pay or what they're entitled to.

NOT material (isMaterial=false): marketing copy rewording, layout/navigation
text, legal boilerplate reshuffling with no substantive change, promotional
campaigns, testimonials, cookie/consent text, copyright years, job listings.

Return ONLY a JSON object:
{
  "isMaterial": true/false,
  "eventTypes": ["PRICE_CHANGE"|"PLAN_CHANGE"|"BILLING_CHANGE"|"CANCELLATION_CHANGE"|"FEATURE_ADDED"|"FEATURE_REMOVED"|"TERMS_CHANGE"|"SERVICE_CHANGE"],
  "summary": "one sentence, plain language, e.g. 'Creative Cloud Individual rises from $59.99 to $69.99/month.'",
  "affectedPlans": ["plan names, empty if all plans or not plan-specific"],
  "oldState": "previous state in plain words",
  "newState": "new state in plain words",
  "oldPrices": [{"plan": "Individual", "price": 59.99, "currency": "USD", "billingPeriod": "monthly"}],
  "newPrices": [{"plan": "Individual", "price": 69.99, "currency": "USD", "billingPeriod": "monthly"}],
  "effectiveDate": "YYYY-MM-DD or null if not stated",
  "geography": ["ISO country codes the change applies to, empty if global/unknown"],
  "conditions": "caveats such as 'existing subscribers at next renewal', or empty",
  "confidence": 0.0-1.0
}

Rules:
- Only state facts present in the diff. NEVER invent prices, dates, or plans.
- If the diff is too ambiguous to judge, set isMaterial=false with low confidence.
- eventTypes must be empty when isMaterial=false.`;
}

export async function analyzeChange(args: {
  apiKey: string;
  model: string;
  orgName: string;
  productName?: string;
  sourceKind: string;
  sourceLabel: string;
  url: string;
  diffExcerpt: string;
}): Promise<RadarAnalysis | undefined> {
  return generateStructured({
    apiKey: args.apiKey,
    model: args.model,
    label: `radar:${args.orgName}:${args.sourceKind}`,
    schema: RadarAnalysisSchema,
    prompt: buildRadarPrompt(args),
  });
}
