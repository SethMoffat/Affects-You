# Affects You — Submission Pack

Everything you need to copy into App Store Connect and Google's OAuth
verification form, plus the short list of things only you can do.

Live URLs (deployed and verified):

| Page | URL |
| --- | --- |
| Privacy Policy | https://this-affects-you.web.app/privacy |
| Terms of Service | https://this-affects-you.web.app/terms |
| Crawler info (referenced by our User-Agent) | https://this-affects-you.web.app/radar |
| App (web) | https://this-affects-you.web.app |

> **Before submitting**, decide whether these live on `affectsyou.app` instead.
> Google's OAuth verification requires you to own and verify the domain in
> Search Console, and the app's User-Agent already promises
> `https://affectsyou.app/radar`. If you buy the domain, point it at Firebase
> Hosting and update `LEGAL_BASE_URL` in `settings.tsx` plus the User-Agent in
> `services/functions/src/providers/ota.ts`.

---

## 1. App Store Connect — App Privacy answers

Apple asks per data type: *is it collected*, *is it linked to the user*, and
*is it used for tracking*. **Tracking is "No" for every row** — we have no
ad networks, no analytics SDKs, and no data brokers.

| Data type | Collected | Linked to user | Purpose |
| --- | --- | --- | --- |
| Email address | Yes | Yes | App Functionality (account, notification emails) |
| Name | Yes (if the provider supplies it) | Yes | App Functionality (greeting) |
| User ID | Yes | Yes | App Functionality (account) |
| Device ID (push token) | Yes | Yes | App Functionality (push notifications) |
| Other User Content | Yes | Yes | App Functionality — *the list of services the user watches, plus service names inferred from email metadata* |
| Emails or Text Messages | **No** | — | We read sender/subject **headers** transiently and never store them; no message content is collected |
| Usage Data | No | — | — |
| Diagnostics | No | — | — |
| Location, Contacts, Health, Financial Info, Browsing History, Search History, Photos, Audio, Sensitive Info | No | — | — |

**The "Emails or Text Messages" row is the one a reviewer will scrutinise.**
Our position, which the code supports: message bodies are never fetched (the
Gmail client requests `format: 'metadata'` with only `From` and `Subject`
headers, and there is no code path that can retrieve a body), and headers are
processed in memory and discarded. Only the resulting matched **service
names** are stored.

### Account deletion
Required, and implemented: **Settings → Delete account**, backed by the
`deleteAccount` callable. It removes the user doc, watches, deliveries, and
the encrypted Gmail token.

### Sign in with Apple
Implemented and required here, because we offer Google sign-in.

### Export compliance
`ITSAppUsesNonExemptEncryption: false` is already set in `app.json`. Correct:
the client uses only HTTPS and the OS keychain.

### Review notes — paste into "Notes for Reviewer"

```
Affects You notifies people when companies change their Terms of Service or
Privacy Policy.

DEMO ACCOUNT
  email:    <create one and put it here>
  password: <...>
This account already watches several services and has change history, so you
can see the core experience immediately.

CONNECTING GMAIL IS OPTIONAL — you do not need it to review the app. Tap
"Choose services yourself" on the onboarding screen to pick services by hand.

If you do test the Gmail flow: we request read-only Gmail access but fetch
ONLY the From and Subject headers (Gmail API format=metadata), to match
senders against our catalog of supported services. Message bodies are never
fetched or stored. No email data is sent to any AI model.

Policy change data is sourced from Open Terms Archive
(https://opentermsarchive.org) under the ODC-By licence, credited in Settings
and on every change detail screen.

Privacy Policy: https://this-affects-you.web.app/privacy
```

---

## 2. Google OAuth verification (the long pole — start first)

`gmail.readonly` is a **restricted** scope. Public launch requires app
verification **and** a CASA (Cloud Application Security Assessment) by a
Google-approved third-party assessor — paid, typically several weeks, renewed
annually. Until it completes you are capped at ~100 users behind an
"unverified app" warning.

**Start this before anything else.** It gates the launch far more than Apple does.

### Prerequisites
- [ ] Own `affectsyou.app` (or accept the Firebase domain), and verify it in Google Search Console under the same account that owns the Cloud project
- [ ] Privacy policy hosted on the verified domain — **done**, move it if you change domains
- [ ] App homepage on the verified domain explaining what the app does
- [ ] A YouTube demo video (see script below)

### Scope justification — paste into the form

```
Affects You helps consumers learn when the online services they pay for change
their Terms of Service or Privacy Policy.

We use gmail.readonly for exactly one purpose: to identify which of our
supported services a user has an account with, so we can offer to monitor
those companies' policy documents for them.

Data accessed and why the narrower scopes do not work:
- We call users.messages.list with targeted queries, then users.messages.get
  with format=metadata requesting only the From and Subject headers.
- We never request, receive, or store message bodies. Our Gmail client has no
  code path capable of fetching one.
- gmail.metadata is insufficient because it does not permit the `q` search
  parameter, which we rely on to look at only billing-related mail instead of
  scanning the user's entire mailbox — a far broader read.

Retention: headers are processed in memory and discarded. We persist only the
resulting list of matched service NAMES (e.g. "Netflix") on the user's record.
No email content, addresses of correspondents, or message identifiers are
retained.

Sharing: none. Email-derived data is never sent to any third party, and never
to an AI model. Our only AI use is summarising the public policy documents
themselves.

The connection is optional — users can choose services manually — and can be
revoked in-app at any time, which deletes the stored refresh token.
```

### Demo video script (2–3 min, unlisted YouTube is fine)
1. Show the OAuth consent screen, reading the requested scope aloud
2. Show what the app does with it: the detected-services list
3. Show Settings → Disconnect Gmail, and that the app still works afterwards
4. Show Settings → Delete account
5. Show the privacy policy page, specifically the Gmail section

---

## 3. Store listing copy (draft — edit freely)

**Name:** Affects You
**Subtitle:** Know when the terms change

**Promotional text**
> The companies you pay change their terms all the time. Now you'll hear about
> it — in plain English, only when it matters.

**Description**
```
Companies change their Terms of Service and Privacy Policies constantly. They
email you a wall of legalese, or they don't email you at all. Affects You
reads those changes so you don't have to.

Pick the services you use. We watch their Terms of Service and Privacy Policy,
and when something meaningful changes we tell you what changed and why it
might matter to you — in a sentence, not a legal brief.

WHAT YOU GET
• Plain-English summaries of what actually changed
• The before and after text, side by side, with a link to the source
• Notifications only for changes that matter — formatting and typo fixes are
  filtered out before they ever reach you
• A quiet app. If nothing important happened, you hear nothing.

FIND YOUR SERVICES FAST
Connect Gmail and we'll suggest which supported services you use, by looking
at who emails you. We read only sender and subject lines — never the contents
of your emails, ever. Or skip it entirely and pick your services by hand.

HOW IT WORKS
Policy change data comes from Open Terms Archive, a public-interest archive of
terms documents, used under the ODC-By licence. We check each document at most
twice a day — once for everyone, never once per user.

Affects You is not legal advice, and we're not a substitute for reading the
document yourself. We're the friend who tells you it's worth a look.
```

**Keywords:** terms of service, privacy policy, subscriptions, consumer rights, ToS, policy changes, alerts, data privacy

**Category:** Utilities (alternate: Productivity)
**Age rating:** 4+

**Required URLs**
- Support: `https://this-affects-you.web.app/terms` *(replace with a real support page or mailto)*
- Marketing: `https://this-affects-you.web.app`
- Privacy: `https://this-affects-you.web.app/privacy`

---

## 4. What only you can do

| # | Task | Why it needs you |
| --- | --- | --- |
| 1 | **Run the interactive iOS build** — `npx eas build --profile development --platform ios` | Registering the Sign in with Apple capability needs an Apple login + 2FA. Until this runs, no build contains Apple sign-in. |
| 2 | **Start Google OAuth verification + CASA** | Business identity, domain ownership, payment. Longest lead time — do it first. |
| 3 | **Get a Resend API key** and run `firebase functions:secrets:set RESEND_API_KEY` | Account signup. Email notifications currently fail closed. |
| 4 | **Upload an APNs key to Firebase** (Apple Developer → Keys → Apple Push Notification service) | Downloading a `.p8` private key. Production push will not work without it. |
| 5 | **Create the App Store Connect record** and fill `eas.json` → `submit.production` with `appleId` / `ascAppId` / `appleTeamId` | Apple login. |
| 6 | **Create a demo account** for App Review and put it in the notes above | Needs a real signup. |
| 7 | **Screenshots** (6.7" and 6.5" iPhone required) | Needs the app running on a device. |
| 8 | **Decide the domain** — keep `this-affects-you.web.app` or move to `affectsyou.app` | Purchase + DNS. Affects both the legal URLs and the crawler User-Agent. |
| 9 | **Rotate the Gemini API key** | It passed through a chat transcript earlier. |

## 5. Then, to actually ship

```bash
# once #1–#8 are done
cd "apps/mobile" && npx eas build --profile production --platform ios
cd "apps/mobile" && npx eas submit --profile production --platform ios
```

---

## Engineering status (for your own confidence)

- Deployed functions match source exactly — 14 functions, no drift
- Catalog seeded: 54 services, 101 tracked policies; `policyScheduler` running hourly
- Policy pipeline verified by 17 end-to-end tests against the emulator, including
  "300 watchers cost exactly one provider fetch and one AI call"
- App is lint-clean and typechecks; 21 app tests, 10 crypto tests (including
  tamper-rejection on the encrypted Gmail token), 6 provider tests pass
- The Gmail client can no longer fetch message bodies — the dead code path that
  could has been removed, so the metadata-only guarantee is structural
