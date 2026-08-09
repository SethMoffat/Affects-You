import { ImpactResolutionSchema, type ImpactResolution } from '@affects-you/shared';
import type { ChangeEvent, Relationship } from '@affects-you/shared';
import { generateStructured } from '../lib/gemini';

/**
 * AI ambiguity resolution — used ONLY when deterministic rules cannot decide
 * (e.g. the change is plan-specific and the user's plan is unrecorded).
 * A failed/invalid response means NO impact (conservative default).
 */

export function buildResolutionPrompt(
  event: ChangeEvent,
  relationship: Relationship,
  ambiguityReason: string,
): string {
  return `A company changed something. Decide whether it affects this specific customer.

The change:
- Summary: ${event.summary}
- Types: ${event.eventTypes.join(', ')}
- Affected plans: ${event.details.affectedPlans.join(', ') || 'not plan-specific'}
- Old: ${event.details.oldState || 'n/a'}
- New: ${event.details.newState || 'n/a'}
- Conditions: ${event.details.conditions || 'none stated'}

The customer's relationship:
- Organization: ${relationship.orgName}
- Product: ${relationship.productName || 'unknown'}
- Plan: ${relationship.planName || 'unknown'}
- Pays: ${relationship.price !== undefined ? `${relationship.currency} ${relationship.price} ${relationship.billingPeriod}` : 'unknown amount'}

Why rules couldn't decide: ${ambiguityReason}

Return ONLY JSON:
{
  "applies": true/false,
  "reason": "one sentence explaining the decision in plain language",
  "confidence": 0.0-1.0
}

Be conservative: if you cannot tell from the facts above, answer applies=false
with your honest confidence. Never guess plans or prices not stated.`;
}

export async function resolveAmbiguousImpact(args: {
  apiKey: string;
  model: string;
  event: ChangeEvent;
  relationship: Relationship;
  ambiguityReason: string;
}): Promise<ImpactResolution | undefined> {
  return generateStructured({
    apiKey: args.apiKey,
    model: args.model,
    label: `impact-resolve:${args.event.id}`,
    schema: ImpactResolutionSchema,
    prompt: buildResolutionPrompt(args.event, args.relationship, args.ambiguityReason),
  });
}
