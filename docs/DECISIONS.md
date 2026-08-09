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
