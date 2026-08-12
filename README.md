# Affects You

Affects You watches the **Terms of Service** and **Privacy Policy** of the
services you use and tells you — in plain English — when something important
changes.

> Pick the services you use. Affects You watches their rules. If something
> important changes, we tell you.

- **Free tier:** watch up to 3 services. No payments in the product yet.
- **Data source:** [Open Terms Archive](https://opentermsarchive.org) (the
  `contrib` collection), consumed server-side under the ODC-By license, behind
  a provider abstraction so additional sources or our own crawlers can be
  added without touching the app.
- **Find your services:** pick them manually, or connect Gmail (read-only)
  and we detect the services you use from **sender metadata only** — bodies
  are never fetched, and nothing about your mailbox is stored beyond the
  ranked service list.
- **Notifications:** push and email by default; push-only, email-only, or
  neither in Settings. Formatting-only and typo-only policy edits never
  notify anyone.

## Repo layout

| Path                 | What it is                                                          |
| -------------------- | ------------------------------------------------------------------- |
| `apps/mobile`        | Expo (SDK 57) app — iOS-first, also Android/web                     |
| `packages/shared`    | Zod schemas shared by app + backend (single source of truth)        |
| `services/functions` | Firebase Functions v2 backend (one esbuild bundle)                  |
| `scripts/`           | Catalog seed (`seed-catalog.mjs` + `catalog-data.mjs`), admin grant |
| `docs/`              | Architecture, decisions, setup                                      |

## How it works (short version)

1. `policyScheduler` (hourly) finds tracked policies due for a check and
   enqueues jobs (Pub/Sub + a Firestore jobs ledger for exactly-once work).
2. `onPolicyCheck` asks Open Terms Archive for the latest version of that
   document. Same version → done. New version → diff against our stored copy,
   drop trivial changes deterministically, then ask Gemini one question about
   the changed lines only: _is this meaningful to a normal user, and how would
   you explain it?_ The answer is schema-validated; invalid output is stored
   as `unclassified`, never shown, and retried.
3. Meaningful changes become `policyChanges` documents and `onPolicyNotify`
   fans them out to every watcher, respecting each user's channel prefs.
4. The app shows a friendly eye watching your services, a change history, and
   a detail screen with _what changed_, _why you might care_, and before/after
   excerpts — never a wall of legalese.

## Development

```bash
npm install
npm run typecheck        # all workspaces
npm test                 # all workspaces
npm run emulators        # firebase emulator suite
node scripts/seed-catalog.mjs   # seed the services catalog (emulator or prod)
npm run app              # Expo dev server
```

Secrets live in Google Secret Manager (`GEMINI_API_KEY`,
`GOOGLE_OAUTH_CLIENT_SECRET`, `RESEND_API_KEY`, `TOKEN_ENCRYPTION_KEY`) —
never in code, env files, or the client bundle. See `docs/SETUP.md`.
