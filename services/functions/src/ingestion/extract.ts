import { ExtractionResultSchema, type ExtractionResult } from '@affects-you/shared';
import { generateStructured } from '../lib/gemini';

/**
 * One email → structured subscriptions, via Gemini in JSON mode.
 * The output is schema-validated; garbage in the response means the email is
 * simply skipped (never stored, never guessed).
 */

export function buildExtractionPrompt(input: {
  senderDomain: string;
  subject: string;
  date: string;
  body: string;
}): string {
  return `You extract consumer subscription facts (paid OR free) from a single email.

Return ONLY a JSON object with this exact shape:
{
  "subscriptions": [
    {
      "organization": "company name, e.g. GitHub",
      "product": "product name if distinct from the company, e.g. Copilot — else empty string",
      "plan": "plan/tier name, e.g. Pro, Premium Individual — else empty string",
      "price": 10.0,
      "currency": "USD",
      "billingPeriod": "weekly|monthly|quarterly|yearly|one_time|unknown",
      "renewalDate": "YYYY-MM-DD or null",
      "emailType": "receipt|renewal_notice|plan_confirmation|price_change|trial|cancellation|other",
      "confidence": 0.96
    }
  ]
}

Rules:
- Only include ACTUAL services/subscriptions this email is evidence of — an
  ongoing relationship between the recipient and a service.
- FREE subscriptions, free tiers, and active trials count when the email
  clearly confirms the relationship (welcome/plan confirmation) — use price
  null. Marketing invitations to join something are NOT evidence.
- Newsletters, mailing lists, loyalty/rewards programs, and account signups
  are NOT subscriptions unless they are paid.
- One-off product purchases (physical goods, a single app/game/movie) are NOT
  subscriptions — skip them unless they start an ongoing service.
- Cancellation/expiry confirmations ("your subscription has been canceled/ended")
  ARE evidence — extract them with emailType "cancellation". They tell us the
  relationship existed and when it ended.
- "product" repeats the company name? Use an empty string instead.
- Not a subscription/billing email (marketing, shipping, security, social)? Return {"subscriptions": []}.
- Never invent prices or dates that are not stated. Omit unknown fields or use null.
- price is the per-period amount as a number, no currency symbols.
- confidence reflects how certain the email supports the extracted facts (0-1).
- Maximum 5 subscriptions.

Email metadata:
- Sender domain: ${input.senderDomain}
- Subject: ${input.subject}
- Date: ${input.date}

Email content:
"""
${input.body}
"""`;
}

export async function extractSubscriptions(args: {
  apiKey: string;
  model: string;
  senderDomain: string;
  subject: string;
  date: string;
  body: string;
}): Promise<ExtractionResult | undefined> {
  return generateStructured({
    apiKey: args.apiKey,
    model: args.model,
    label: `gmail-extract:${args.senderDomain}`,
    schema: ExtractionResultSchema,
    prompt: buildExtractionPrompt(args),
  });
}
