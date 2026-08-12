# Implementation decisions

A running log, per phase. Newest entries at the bottom of each section.

## Phase 1 — Foundation

- **npm workspaces monorepo** (`apps/mobile`, `packages/shared`, `services/functions`).
  One install, one CI, shared types without publishing.
- **`packages/shared` is a source-only package** (`main: src/index.ts`). Metro transpiles it
  for the app; the backend bundles it with esbuild; jest maps it via `moduleNameMapper`.
  No build step, no version skew.
- **Functions bundle with esbuild** (`firebase-admin`/`firebase-functions` external, everything
  else bundled). This sidesteps npm-workspace deploy problems and speeds cold starts. Deploy
  ships `dist/index.js` + the two runtime deps.
- **One Functions codebase, three logical modules** (`api`, `ingestion`, `radar` + `impact`,
  `notify`). Directories share only `lib/` and the shared package, so any module can be lifted
  into its own Cloud Run service later without rewriting call sites: the contracts are
  Firestore documents and Pub/Sub messages, not in-process calls.
- **Firebase JS SDK in the app (not react-native-firebase).** Works in Expo Go, on web, and
  in dev builds without native config; auth persistence via AsyncStorage. Native FCM isn't
  needed because push goes through Expo Push.
- **Timestamps are epoch millis** in every model — trivially serializable across RN, web,
  Node, and JSON, no Firestore Timestamp class leaking into shared code.
- **Zod schemas are the single source of truth** for models _and_ for AI output validation.
  `safeParse` gates every LLM response (Phase 2/4) — the schemas were designed in Phase 1 so
  the whole pipeline types against them.
- **Security rules written up front**: per-user subcollections; impacts/alerts client-writable
  only for feedback/read-state field masks; `gmailTokens` has no client path at all; registry
  world-readable (signed-in) and admin-writable; a catch-all deny.
- **Admin = custom claim** (`admin: true`), not a role document — enforceable directly in
  rules (`request.auth.token.admin`) with no extra reads.
- **Bundle id / package**: `com.affectsyou.app` for both platforms (reverse-DNS, no hyphens,
  identical across stores to simplify Firebase + push config).
- **Google sign-in**: Firebase popup on web; expo-auth-session id-token flow on native
  (no auth proxy — it was removed in newer Expo SDKs; requires per-platform OAuth client ids).
- **RNTL v14 API note**: `render()` is async in the SDK 57 testing stack; app tests await it.

## Phase 2 — Gmail + Relationship Discovery

- **Three-stage funnel before any AI call**: Gmail search operators → metadata
  filter (sender domain + subject signals/vetoes) → body filter (money amount
  AND subscription phrase required). Only survivors are trimmed
  (`focusRelevantContent`, ~4KB of relevant lines) and sent to Gemini one email
  at a time. The mailbox as a whole is never uploaded anywhere.
- **Bounded scan**: hard caps per stage (100 ids/query, 250 metadata fetches,
  120 full fetches, 80 Gemini extractions, concurrency 4) keep worst-case cost
  and latency fixed regardless of inbox size.
- **Evidence, not emails**: relationships store gmail message ids, snippet
  hashes, subjects, and sender domains — enough for provenance and dedupe
  without warehousing mail bodies.
- **Deterministic relationship ids** (`hash(uid, orgKey, productKey, planKey)`)
  - Firestore `create()` make scan retries naturally idempotent.
- **Rejected = tombstone**: a rejected relationship is kept and future scans
  skip its identity, so "Not mine" decisions are permanent.
- **Incremental sync via history.list** with the stored `historyId`; expired
  cursors fall back to a `newer_than:7d` search — never a full rescan. A daily
  scheduler covers all connected users; Gmail push (users.watch) can be added
  later without restructuring.
- **OAuth**: server-built consent URL with HMAC-signed state (uid + return URL,
  10-min TTL); refresh tokens AES-256-GCM encrypted in `gmailTokens/{uid}`
  (no client read path in rules); scope is exactly `gmail.readonly`; declining
  consent round-trips cleanly with no side effects.
- **Confidence policy**: ≥0.85 → 'likely', below → 'needs_review'; multiple
  independent emails for the same identity add a +0.05 boost. Only user
  approval produces 'confirmed'.

## Phase 3 — Relationships UI + Organization Registry

- **Admin interface lives inside the Expo web app** (`/admin` routes) instead of
  a separate web project: one codebase, one design system, and the web build
  already exists. Gating is a Firebase custom claim checked client-side for
  navigation and enforced server-side by Firestore rules.
- **Registry writes go straight from the admin client to Firestore** (rules
  allow admin-claim tokens). No dedicated admin API needed for the MVP; if
  registry edits later need side effects, a callable can wrap the same writes.
- **Seed data is code** (`scripts/registry-data.mjs`): a hand-curated list of
  12 consumer organizations with products, plans, aliases, and official
  pricing/terms/cancellation URLs. Idempotent merge-writes; emulator-aware.
- **Statuses**: 'Confirmed' (user-approved), 'Likely' (high-confidence
  extraction), 'Needs review' (low confidence), plus 'Paused' and rejected
  tombstones. The Services tab groups by these; approval always requires the
  user's tap.
- **Pull-to-refresh on Services triggers a real incremental Gmail sync** when
  connected — refreshed data, not a fake spinner.
- **No native pickers**: ChipSelect (custom chips) keeps forms identical across
  iOS/Android/web and avoids another dependency.

## Phase 4 — Radar monitoring + change detection

- **The cost ladder is explicit in code** (`evaluateSnapshot`): baseline →
  hash-equal stop → deterministic cosmetic filter → AI. Each rung is pure and
  unit-tested; Gemini only ever sees a bounded diff excerpt (≤8KB), never a page.
- **Readable-text extraction is the hash foundation**: strip
  scripts/styles/nav/footers/forms/consent-and-chrome patterns, scope to
  `<main>` (or a per-source `contentSelector`), then emit semantic text blocks.
  Verified hash-stable across markup/attribute/analytics churn on synthetic
  pages AND against the live github.com/pricing page (701KB HTML → 27KB text,
  deterministic hash, empty self-diff).
- **Cosmetic pre-filter is conservative**: only obviously-noise lines
  (copyright years, "last updated" stamps, version numbers, view counts) can
  suppress analysis; one real changed line forces the model to judge.
- **Fetch failure ≠ change**: failures increment a counter with exponential
  backoff (cap 24h), flip to 'failing' at 5 consecutive errors for admin
  attention, and never touch content state. `lastHash` only advances on
  successful analysis, so a Gemini outage retries next cycle instead of
  losing the change.
- **Invalid model output creates a `pending_review` ChangeEvent** with the raw
  diff attached (admin judges), not a user alert and not a silent drop.
- **Auto-confirm threshold 0.8**: confident material changes flow straight to
  the Impact queue; below that, admin review gates the pipeline.
- **Deterministic ChangeEvent ids** (`hash(sourceId, prevSnap, newSnap)`) make
  redelivered jobs collapse into one event.
- **Snapshots**: text in Cloud Storage keyed by content hash (free dedupe),
  metadata in Firestore.

## Phase 5 — Impact Engine

- **Query-first fan-out**: candidates come from two collection-group queries
  (`orgId ==` and `orgKey ==`, status in confirmed/likely) so unlinked/manual
  relationships are matched too. No user scans; no model in the narrowing path.
- **Deterministic verdicts with three outcomes**: applies / not_applicable /
  ambiguous. Rules cover product scope (id or normalized-key match; org-wide
  types cover product-less relationships), plan scope (registry alias
  resolution), and geography (relationship country, then profile country).
- **AI only on 'ambiguous'** (e.g. plan-specific change, user's plan unknown):
  Gemini answers applies/reason/confidence under ImpactResolutionSchema; a
  missing or invalid "yes" means NO impact — conservative by construction.
- **Unknown region + geo-limited change**: impact is created but confidence is
  multiplied to land below the notify threshold — visible in-app, no push/email.
- **Money deltas**: new price for the user's plan (or a single unattributed
  price) minus old price, falling back to the user's own recorded price;
  annualized via shared money helpers. A price attributed to a different plan
  never produces a delta.
- **Copy is composed from facts**: reason cites the user's product/plan and
  renewal-after-effective-date timing; consequence states the signed
  per-period and annual delta ("increases about $10/month ($120/year)").
- **Idempotency**: deterministic impact ids + `create()`, and a per-event
  `impactsProcessedAt` guard so redelivered jobs never double-fan-out.

## Phase 6 — Alerts + main UX

- **Severity policy is pure code** (`severityFor`): critical only when cost
  rises AND renewal lands within ~30 days of the effective date; material for
  money/rights changes; info for everything else. Info never pushes by default.
- **Three notification bars must ALL clear before push/email**: impact
  confidence ≥ 0.6, severity ≥ the user's own minSeverity (default material),
  and the channel enabled. In-app alerts always exist regardless.
- **One alert per (user, changeEvent, relationship) forever** via dedupeKey →
  deterministic doc id; notification channel failures mark the channel
  'failed' but never fail or duplicate the alert.
- **Alert detail separates fact from inference**: a "Confirmed from official
  source" card (summary, before/after states, effective date, conditions,
  detected date, link to the company's own page) vs. an "Affects You's
  interpretation" card (why it applies, consequence, delta, confidence,
  deterministic-vs-AI provenance).
- **Feedback loops close**: any negative feedback dismisses the impact AND the
  alert; feedback values land on the impact doc for the Phase 7 admin view.
- **Push deep links**: notification payload carries `/alert/{id}`; the app
  routes on tap from both cold start and foreground.
- **Push registration is explicit** (Settings toggle → permission prompt →
  token into the user doc), not an app-boot ambush.

## Phase 7 — Reliability, privacy, admin ops

- **Deletion is layered**: `purgeExtractedData` (Gmail-discovered relationships
  - derived impacts/alerts; manual entries survive) vs `deleteAccount` (revoke
    Gmail grant, wipe all subcollections, delete auth user). Both are callables —
    clients can't half-delete; the app double-confirms account deletion.
- **The queue completes its story**: enqueue (dedup) → claim (transactional) →
  complete/fail (attempts + exponential backoff hint) → `jobRetrier` republishes
  'failed' jobs past their backoff every 30 min → 'dead' at 5 attempts for
  admin eyes. At-least-once delivery is safe end-to-end because every consumer
  claims before working.
- **Human gate as a callable** (`reviewChangeEvent`): approval flips status AND
  enqueues impact matching — clients never publish to Pub/Sub.
- **Admin dashboard reads via count() aggregations** (adminStats) — six counters
  in one round trip each, no document scans.
- **Feedback surfacing**: collection-group query ordered by `feedbackAt` (field
  override index) — only impacts with feedback have the field, so the index IS
  the filter.
- **Audit coverage**: every consequential transition (user/account, gmail
  connect/scan, extraction, change events, review decisions, impacts, alerts,
  notifications) writes an append-only, ids-only audit entry; audit failures
  never break the main path.

## Phase 8 — Testing + production polish

- **Scenario tests chain the real pipeline pieces** (extract → hash → diff →
  faked-Gemini analyze → match → severity) instead of mocking each seam: the
  Adobe price rise flows to a critical alert; Spotify legal-shuffle yields no
  event; cosmetic changes provably never invoke the model; Copilot's
  plan-specific change hits Pro users only; duplicate emails collapse and stay
  collapsed; four flavors of invalid AI output all fail to undefined; an
  offline source's recovery stops at the hash gate.
- **React Compiler purity rules were treated as design feedback**, not lint
  noise: wall-clock reads moved to lazy state, Animated values out of
  `useRef().current`, subscription state keyed by uid instead of reset
  synchronously in effects.
- **Final counts**: 154 unit/scenario tests + 19 Firestore-rules emulator
  tests; functions bundle builds (esbuild, 31.8MB); web export renders all 20
  routes statically.

## Phase 9 — The OTA pivot (supersedes Phases 4–7 product surface)

The product was rebuilt around policy-change monitoring: Affects You now
watches Terms of Service / Privacy Policy documents via Open Terms Archive
and notifies the users watching each service. Radar (page crawling), the
Impact Engine (plan matching), relationships, and the admin review UI were
retired; the design creed survived the pivot intact.

- **Open Terms Archive behind a provider seam.** The pipeline consumes a
  `ChangeDataProvider` interface, never OTA directly. OTA's collection API
  endpoint is resolved at runtime from opentermsarchive.org/collections.json
  (the bare-IP servers documented there have moved before) with
  `OTA_API_BASE_URL` as a pin/escape hatch. 404 = "not tracked" (permanent,
  config drift); other failures are transient and ride the existing
  backoff/failing health model. ODC-By attribution links the archived version
  from the change-detail screen.
- **We keep our own copy of the last processed version** in Cloud Storage and
  diff locally instead of trusting provider history endpoints — the cursor
  advances only after a version is fully processed, so a Gemini outage
  re-analyzes rather than losing a change (the radar invariant, kept).
- **Meaningfulness has two gates**: a deterministic trivial-change filter
  (whitespace, Markdown reshuffling, date stamps, punctuation/case churn)
  suppresses for free; the model judges only real diffs and only through
  `PolicyAnalysisSchema` (string caps are transforms, so a rambling model
  degrades instead of failing). Invalid output → `unclassified` change,
  stored, never shown, retried.
- **The free tier is enforced server-side**: `setWatchedServices` is the only
  writer of watches (transactional ≤3 + catalog membership); rules deny direct
  client writes so the limit cannot be bypassed. `MAX_WATCHED_SERVICES` lives
  in the shared package so app copy and backend enforcement can't drift.
- **Gmail detection is metadata-only.** The old extraction pipeline (bodies,
  Gemini, relationships, curation) is gone; detection reads From/Subject of
  targeted searches, matches registrable sender domains and display-name
  aliases against the catalog, scores by frequency × recency × billing-ish
  subjects, and stores only the ranked list. Unsupported senders are dropped
  at detection time.
- **Notification fan-out chooses "rare duplicate over silent miss"**: the
  delivery doc is created after the sends with real channel outcomes; a crash
  between send and write can re-notify on retry, which we prefer to a user
  never learning about a change. Deliveries also carry the app's unread state.
- **The lost lib/ directories were rebuilt from call-site evidence** (the
  `.gitignore` bare `lib/` pattern had kept them out of every commit) and the
  pattern narrowed to `services/functions/lib/` with a warning comment. The
  QA simulation and its report described the retired pipeline and were
  removed rather than left to rot.
