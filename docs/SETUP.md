# Setup — from zero to running beta

## Prerequisites

- Node 20+ (22 recommended), npm 10+
- Java 11+ (Firebase emulators; 17+ recommended)
- A Firebase project on the **Blaze** plan (Functions + outbound network access)
- Google Cloud console access to the same project

## 1. Install

```bash
npm install
```

## 2. Firebase project

1. Create a Firebase project (or use an existing one).
2. Enable **Authentication** → sign-in methods: _Email/Password_ and _Google_.
3. Enable **Firestore** (production mode — rules in this repo are strict).
4. Enable **Storage**.
5. Register a **Web app** in Project settings and copy its config.
6. Register **iOS** (bundle id `com.affectsyou.app`) and **Android**
   (package `com.affectsyou.app`) apps when you're ready for device builds.

```bash
cp .firebaserc.example .firebaserc     # set your project id
cp apps/mobile/.env.example apps/mobile/.env    # paste the web app config values
cp services/functions/.env.example services/functions/.env
```

## 3. Google Cloud APIs

In the Google Cloud console for the same project, enable:

- **Gmail API** (subscription discovery)
- **Cloud Pub/Sub** (Gmail push notifications, pipeline queues)
- **Secret Manager** (secrets)

## 4. OAuth consent + client

1. Configure the OAuth consent screen (External). Scope:
   `https://www.googleapis.com/auth/gmail.readonly` — the app never requests more.
2. Create an **OAuth Web client**. Add the deployed `gmailOAuthCallback` function URL
   (and the emulator URL for dev) to _Authorized redirect URIs_.
3. Put the client id in both env files; store the secret:

```bash
firebase functions:secrets:set GOOGLE_OAUTH_CLIENT_SECRET
```

For native Google **sign-in** (not Gmail access), also create iOS/Android OAuth client ids
and put them in `apps/mobile/.env`.

## 5. Remaining secrets

```bash
firebase functions:secrets:set GEMINI_API_KEY        # aistudio.google.com API key
firebase functions:secrets:set RESEND_API_KEY        # resend.com, verify your sending domain
firebase functions:secrets:set TOKEN_ENCRYPTION_KEY  # openssl rand -base64 32
```

## 6. Deploy backend

```bash
firebase deploy --only firestore:rules,firestore:indexes,storage
firebase deploy --only functions
```

## 7. Run the app

```bash
npm run app        # scan QR with Expo Go / run on simulator
npm run web        # browser
```

### Local development with emulators

```bash
npm run emulators                        # auth, firestore, functions, pubsub, storage
# in apps/mobile/.env set: EXPO_PUBLIC_USE_EMULATORS=1
npm run app
```

## Admin access

Admin screens and admin-only Firestore paths require a custom claim:

```bash
# scripts/grant-admin.mjs <uid> — see docs/ARCHITECTURE.md (Admin section)
node scripts/grant-admin.mjs <uid>
```

## Tests

```bash
npm test                 # unit tests, all workspaces
npm run typecheck
npx firebase emulators:exec --only firestore --project demo-affects-you "npm --prefix services/functions run test:rules"
```
