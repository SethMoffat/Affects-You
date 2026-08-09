# Architecture

## Principles

1. **Monitor each source once, globally.** A pricing page is fetched on a schedule regardless
   of how many users care about it. Changes fan out to users through database queries.
2. **AI is the last resort, not the first.** Hash before diff, diff before AI, deterministic
   matching before AI reasoning. If nothing changed, no model is called. If rules can decide,
   no model is called.
3. **LLM output is untrusted input.** Every model response is validated against zod schemas;
   failures are dropped or routed to admin review — never stored as fact.
4. **Users own their data.** Per-user subcollections, strict rules, backend-only pipeline
   writes, no raw email storage, encrypted OAuth tokens, full disconnect/delete paths.

## System overview

```
                       ┌────────────────────────────────────────────────┐
                       │                  Expo app                      │
                       │   Today · Services · History · Settings        │
                       └────────────┬───────────────────────────────────┘
                                    │ Firebase Auth + Firestore SDK + callables
                                    ▼
┌──────────────────────────────────────────────────────────────────────────┐
│                     Firebase Functions (one codebase)                    │
│                                                                          │
│  src/api         Main API — user provisioning, Gmail OAuth, account ops  │
│  src/ingestion   Ingestion Worker — Gmail search → filter → Gemini       │
│  src/radar       Radar Worker — fetch → normalize → hash → diff → Gemini │
│  src/impact      Impact Engine — ChangeEvent × Relationships → Impacts   │
│  src/notify      Alerts → push (Expo) + email (Resend)                   │
└──────────┬────────────────┬──────────────────┬───────────────────────────┘
           │                │                  │
           ▼                ▼                  ▼
      Firestore      Cloud Storage        Pub/Sub topics
   (documents/state) (page snapshots)  (pipeline job queue)
```

The three worker groups are separate modules with no cross-imports except `lib/` and
`@affects-you/shared` — they can be split into standalone Cloud Run services later by
lifting each directory out and reusing the same Firestore contracts.

## Data model (Firestore)

```
users/{uid}                        User — profile, notification prefs, gmail connection state
  relationships/{id}               Relationship — a service the user pays for
  impacts/{id}                     Impact — a change that affects this user, and why
  alerts/{id}                      Alert — the user-facing notification for an impact
gmailTokens/{uid}                  Encrypted OAuth refresh tokens (no client access, ever)
organizations/{orgId}              Organization Registry (canonical name, aliases, domains)
  products/{productId}             Products + plans (names, aliases, reference prices)
sources/{sourceId}                 Monitored official URLs (kind, schedule, last hash)
  snapshots/{snapshotId}           Snapshot metadata — text lives in Cloud Storage
changeEvents/{eventId}             Structured, validated description of a detected change
jobs/{jobId}                       Pipeline job bookkeeping (idempotency, retries, DLQ)
auditLogs/{logId}                  Append-only audit trail (ids/metadata only)
```

Timestamps are epoch milliseconds. All schemas live in `packages/shared` as zod schemas —
the same validation runs in the app, the backend, and the tests.

### Matching keys

Relationships store `orgKey` / `productKey` / `planKey` — deterministic normalizations
(lowercase, punctuation stripped, corporate suffixes dropped, aliases resolved against the
registry). The Impact Engine finds affected users with a collection-group query on these keys —
never by iterating users, never by asking an LLM "who is affected".

## Pipeline

```
Source fetch ──▶ Change detection ──▶ ChangeEvent ──▶ Impact matching ──▶ Alert ──▶ Notification
   (radar)          (hash+diff)        (validated)      (queries first)     (deduped)   (conservative)
```

Every step is idempotent (deterministic ids + `create()`), retryable, and logged. A fetch
failure increments a failure counter and reschedules with backoff — an outage is never
interpreted as a policy change.

## Cost discipline

| Rule                  | Mechanism                                                                   |
| --------------------- | --------------------------------------------------------------------------- |
| One scan per source   | `sources` collection with `nextFetchAt` cursor; no per-user fetching        |
| Hash before AI        | SHA-256 of normalized text; identical hash → stop                           |
| Diff before AI        | jsdiff on normalized text; only changed hunks + context to Gemini           |
| Narrow user matching  | Firestore collection-group queries on normalized keys                       |
| AI for ambiguity only | Deterministic plan/geo matching first; Gemini only when rules can't decide  |
| Gmail dedupe          | Message-id sets + snippet hashes; incremental history sync after onboarding |
| Cheap storage         | Snapshots in Cloud Storage, metadata in Firestore                           |

## Admin

Admin capability is a Firebase custom claim (`admin: true`), granted via
`scripts/grant-admin.mjs`. The admin interface lives in the Expo web app under `/admin`
(protected client-side by the claim and server-side by security rules + callable checks).
