# Affects You

Affects You watches the paid services in your life — subscriptions, memberships, tools — and
tells you when a company changes something that materially affects **you**: your price, your
plan, your billing, your cancellation rights, your terms.

Most days it says one calm thing: _Everything looks good._

## How it works

1. **Connect Gmail.** Deterministic searches find receipts, renewals, and plan confirmations.
   Only those messages are sent (individually, minimally) to Gemini for structured extraction.
2. **Approve your services.** Extractions become _Relationships_ — "you pay Adobe $59.99/month
   for Creative Cloud Individual" — which you can edit, pause, or delete.
3. **Radar watches official pages.** Every monitored source (pricing, terms, cancellation
   policies) is fetched once globally, normalized, hashed, and diffed. Only meaningfully changed
   text ever reaches an AI model.
4. **Impact Engine connects the dots.** A confirmed change is matched against relationships with
   database queries first, AI only for genuine ambiguity — producing a personal explanation:
   _"Your subscription renews after the new price takes effect: about +$120/year."_
5. **You get one alert.** In-app, push, and email — only when something is material.

## Repository layout

| Path                 | What it is                                                                        |
| -------------------- | --------------------------------------------------------------------------------- |
| `apps/mobile`        | Expo app (iOS, Android, responsive web) — React Native + TypeScript + Expo Router |
| `packages/shared`    | Data model, zod validation schemas, pure domain logic (used by app + backend)     |
| `services/functions` | Backend (Firebase Functions v2): Main API, Ingestion Worker, Radar Worker         |
| `firestore.rules`    | Security rules — user isolation, backend-only pipeline writes                     |
| `docs/`              | Setup guide, architecture, and implementation decisions                           |

## Quick start

```bash
npm install

# App (needs apps/mobile/.env — see docs/SETUP.md)
npm run app          # Expo dev server (iOS/Android/web)
npm run web          # web directly

# Quality gates
npm run typecheck
npm test
npm run lint
npm run format:check

# Firestore rules tests (needs Java for the emulator)
npx firebase emulators:exec --only firestore --project demo-affects-you "npm --prefix services/functions run test:rules"
```

## Configuration & secrets

No credentials are committed, ever. See [docs/SETUP.md](docs/SETUP.md) for the full checklist:

- `apps/mobile/.env` — Firebase web-app config (public identifiers, from `.env.example`)
- `services/functions/.env` — non-secret runtime config
- Secret Manager — `GEMINI_API_KEY`, `GOOGLE_OAUTH_CLIENT_SECRET`, `RESEND_API_KEY`,
  `TOKEN_ENCRYPTION_KEY` via `firebase functions:secrets:set`
- `.firebaserc` — copy `.firebaserc.example` and set your project id

## Documentation

- [docs/SETUP.md](docs/SETUP.md) — project setup from zero to running beta
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — system design and data flow
- [docs/DECISIONS.md](docs/DECISIONS.md) — major implementation decisions per phase
# Affects-You
