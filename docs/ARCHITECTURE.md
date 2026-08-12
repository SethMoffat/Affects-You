# Architecture

Affects You monitors the Terms of Service and Privacy Policy of supported
services via Open Terms Archive (OTA) and alerts the users who watch them.

## Principles

1. **Contracts are Firestore documents and Pub/Sub messages, not in-process
   calls.** Backend modules (`api`, `ingestion`, `policy`, `notify`) share only
   `lib/` and `@affects-you/shared`, so any module can become its own service
   later without a rewrite.
2. **The provider is a seam.** The policy pipeline talks to
   `ChangeDataProvider` (`src/providers/types.ts`); OTA is the first
   implementation. New sources (another archive, our own crawlers) register a
   provider and set `service.provider` — nothing else changes.
3. **Diff before AI, and the model sees only the diff.** Version-id equality
   stops a check for free; a deterministic trivial-change filter (whitespace,
   Markdown reshuffling, date stamps) suppresses noise without a model call;
   Gemini judges at most an 8,000-char excerpt of changed lines.
4. **LLM output is untrusted input.** Every response is zod-validated
   (`PolicyAnalysisSchema`). Invalid output becomes an `unclassified` change:
   stored for audit, never shown, retried next cycle because the version
   cursor deliberately does not advance.
5. **A provider failure is an operational event, never a content change.**
   Failures back off exponentially (cap 24h) and flip the tracked policy to
   `failing` after 5 consecutive misses; no event, no notification.
6. **Idempotency everywhere.** Deterministic ids + Firestore `create()` for
   changes, deliveries, and jobs; a transactional jobs ledger with a 30-minute
   retrier and dead-letter at 5 attempts. Pub/Sub consumers run `retry:false`;
   the ledger is the reliability story.
7. **Gmail is metadata-only.** The detection scan requests the `gmail.readonly`
   scope, reads only From/Subject headers of targeted searches, matches
   senders against the catalog, and stores nothing but the ranked
   `DetectedService` list. Refresh tokens are AES-256-GCM encrypted in a
   collection with no client rule path.

## Modules (services/functions/src)

| Module       | Functions                                                                                | Role                                                                   |
| ------------ | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `api/`       | `health`, `ensureUser`, `setWatchedServices`, `deleteAccount`, `jobRetrier`              | Callables the app uses + job rescue                                    |
| `ingestion/` | `gmailAuthUrl`, `gmailOAuthCallback`, `disconnectGmail`, `startGmailScan`, `onGmailScan` | Gmail OAuth + metadata-only service detection                          |
| `policy/`    | `policyScheduler`, `onPolicyCheck`, `checkPolicyNow`                                     | OTA polling, diffing, AI judgment, change creation                     |
| `notify/`    | `onPolicyNotify`                                                                         | Fan-out to watchers; push (Expo) + email (Resend)                      |
| `providers/` | —                                                                                        | `ChangeDataProvider` interface + OTA adapter                           |
| `lib/`       | —                                                                                        | firestore/COL, jobs ledger, gemini wrapper, crypto, ids, audit, logger |

**OTA endpoint discovery:** collection APIs live on servers that move, so the
adapter resolves the endpoint at runtime from
`opentermsarchive.org/collections.json` (cached 1h). `OTA_API_BASE_URL` pins
it for tests/ops. The API is HTTP-only and CORS-less — server-side use only.
Data is ODC-By; the app's change detail links the archived version as
attribution.

## Data model

| Collection                                | Contents                                                                                                | Client access                                          |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `users/{uid}`                             | profile, notification prefs, gmail state + detected services, `watchedServiceIds`                       | owner read; narrow field-mask update                   |
| `users/{uid}/watches/{serviceId}`         | one doc per watched service                                                                             | owner read; **callable-only writes** (3-service limit) |
| `users/{uid}/deliveries/{changeId}`       | per-user notification record + read state                                                               | owner read; update `read` only                         |
| `services/{id}`                           | supported-services catalog (name, brand color, domains, OTA id, tracked policies)                       | signed-in read                                         |
| `services/{id}/policies/{terms\|privacy}` | tracking cursor: `lastVersionId`, `nextCheckAt`, health                                                 | admin read                                             |
| `policyChanges/{id}`                      | detected changes: whatChanged, whyItMatters, excerpts, status (`published`/`suppressed`/`unclassified`) | signed-in read                                         |
| `gmailTokens/{uid}`                       | encrypted refresh token                                                                                 | none, ever                                             |
| `jobs`, `auditLogs`                       | pipeline ledger, audit trail                                                                            | admin read                                             |

Policy text lives in Cloud Storage (`policy-text/{serviceId}/{policyId}/{versionId}.md`),
never in Firestore. Timestamps are epoch milliseconds everywhere.

## The pipeline

```
policyScheduler (hourly)
  └─ collectionGroup(policies) where status=='active' && nextCheckAt<=now
       └─ enqueue policy-check {serviceId, policyId}          [jobs ledger]

onPolicyCheck
  ├─ provider.getLatestVersion()          (OTA /version/{id}/{type}/latest)
  ├─ same versionId?            → push nextCheckAt, done
  ├─ save text to Storage; no previous copy? → baseline, advance cursor
  ├─ diffPolicy(prev, new)      → trivial-only? advance cursor, done
  ├─ analyzePolicyChange(diff)  → invalid?  unclassified change, cursor stays
  │                             → not meaningful? suppressed change, advance
  └─ meaningful → published policyChange + enqueue policy-notify

onPolicyNotify
  └─ collectionGroup(watches) where serviceId==change.serviceId
       └─ per watcher: prefs → Expo push (/change/{id} deep link) + Resend email
          → create users/{uid}/deliveries/{changeId} with channel outcomes
```

## Mobile app (apps/mobile)

Expo Router, three tabs: **Home** (the eye + watched-service cards +
watch management), **Changes** (history for watched services, unread dots
from deliveries), **Settings** (notification choice, Gmail, about, delete
account). Onboarding: sign-in → manual pick or Gmail scan → top-3
recommendations with the free-tier explainer. Deep link `/change/{id}` from
push taps. The client types its reads with the same shared zod schemas the
backend validates its writes with (runtime validation happens at the backend
boundary; the client trusts backend-written docs).
