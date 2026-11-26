# Security review

**This is a developer's review, not an independent audit or a penetration test.** It records what was examined, what was fixed, and what remains open. Treat "no finding here" as "not found by this method", never as "safe".

## Scope and method

Examined: authentication and sessions, authorisation on every resource type, input validation, file upload and storage, streaming access control, payments and webhooks, real-time (Socket.IO) events, configuration and secret handling, HTTP headers, logging, and dependencies (`npm audit`). Method: reading the code, writing tests that try to break the rules (the attacker's request must fail), and running the compiled production server.

**Not examined:** a real penetration test, fuzzing, load/DoS resilience, your cloud/network configuration, the Firebase and Stripe console settings, mobile reverse-engineering, supply-chain review beyond `npm audit`, and anything that needs real credentials (Firebase, Stripe, SMTP, FCM were never exercised).

## Controls in place (and the tests that prove them)

| Area | Control | Evidence |
|---|---|---|
| Credentials | Passwords live only in Firebase. The API never sees one | `auth.test.ts` |
| Sessions | 15-minute access JWT; opaque refresh token stored only as a SHA-256 hash; atomic rotation; **reuse of a rotated token revokes the whole family** | `auth.test.ts` |
| Cookie auth (web) | Refresh token in an `HttpOnly`, `SameSite=Strict` cookie, plus a required `X-Requested-With` header (CSRF) | `auth.test.ts` |
| Roles | Taken only from the signed token or the database, **never** from request input. Strict zod schemas reject unknown fields (`role`, `plan`, `status` cannot be set by a client) | `auth.test.ts`, `ops.test.ts` |
| Authorisation | Per-resource checks everywhere: playlists (owner/editor/viewer; private ones are *invisible*, not "forbidden"), downloads and notifications (always filtered by the caller's id), sessions, rooms (host-only control) | `playlists.test.ts`, `downloads.test.ts`, `rooms.test.ts` |
| Streaming | HMAC-signed, user-bound, 5-minute URLs; premium-only tracks checked against the stored plan; pending tracks only for admins and the owning artist (checked in the database) | `catalog.test.ts` |
| Uploads | Size cap, **magic-byte** content check (not the client's MIME), storage keys resolved inside the storage root (path-traversal guard), moderation before publication | `catalogOps.test.ts` |
| Injection | Strict typed validation on every input; a NoSQL-operator sanitiser (`$`/`.` keys) before routes; no string-built queries | `auth.test.ts`, `search.test.ts` |
| Payments | Plans change **only** from an HMAC-verified webhook (replay window, idempotent by event id, out-of-order safe) or an admin grant. Checkout takes only a plan name; price/plan ids and redirect URLs are server config; provider errors and the secret keys never reach the client; only Stripe- or Razorpay-hosted https URLs are forwarded. The demo inbox (`MAIL_DEMO`) shows every outgoing email, reset links included, on an unauthenticated page; it is refused at start-up in production, off unless set, escapes everything it renders (tested), and is bounded to 200 messages (`mailDemo.test.ts`). The demo payment mode (`PAYMENT_DEMO`) is refused at start-up in production, is not mounted unless set, uses fixed fake credentials that are valid only against the built-in imitation, and never contacts a real provider (`paymentDemo.test.ts`). Razorpay signatures carry no timestamp, so replays are neutralised by event-id idempotency and `created_at` ordering | `ops.test.ts`, `billing.test.ts`, `razorpay.test.ts` |
| Real-time | Socket auth by verified token + database status check; every event schema-validated; per-socket token-bucket rate limit; server stamps all playback time | `rooms.test.ts` |
| Transport headers | Helmet (HSTS, nosniff, CSP for the API, no-referrer), no `X-Powered-By`; CORS is an allow-list (wildcard refused in production) | verified on the running production build |
| Secrets | Nothing secret in the repo; `.env*` and service-account files are git-ignored; production **refuses** the public placeholder secrets; Authorization headers and cookies are redacted from logs | `env.test.ts` |
| Auditing | Admin actions, role changes and password resets are written to an audit log | `ops.test.ts`, `auth.test.ts` |

## Findings fixed during this review

| # | Finding | Severity | Fix |
|---|---|---|---|
| 1 | **A password reset did not end existing sessions.** A stolen refresh token kept working for up to 30 days after the owner reset their password, which is exactly when an account is most likely compromised | High | Reset now revokes every session of the account (identified by the identity provider's response, not the client) and writes an audit entry. Test proves an old refresh token is dead afterwards, and that another user's sessions are untouched. The test was checked to fail without the fix |
| 2 | **`.env.example`'s placeholder secrets were accepted in production.** They are public and long enough to pass validation, so copying the example into a deployment would have signed all sessions with a publicly known key | High | Production start-up now refuses secrets containing `change-me` |
| 3 | **`cp .env.example .env` produced a server that would not start** (blank optional values were rejected). An availability bug that pushes people toward hand-edited, less-reviewed configs | Medium | Blank now means unset; a test loads the real example file through the validator |
| 4 | `trust proxy` was hard-coded to 1: behind an extra load balancer, every user would share one IP for rate limiting, or a client could forge theirs | Medium | `TRUST_PROXY` setting, documented per topology |
| 5 | Documentation claimed Redis gave "shared rate limits"; limits are per instance | Low (misleading) | Corrected in `.env.example` and the deployment guide |
| 6 | `npm audit` flagged `firebase` → `@firebase/firestore` → `@grpc/grpc-js` (high, 4 findings) in web and admin | see below | Analysed, not "fixed"; see accepted risks |
| 7 | **Three payment-handling mismatches with Stripe's real behaviour**, found by reading the code against Stripe's documentation (not yet by a live run): (a) newer API versions carry the billing period only on subscription *items*, so renewal/expiry dates would silently be missing; (b) the plan came from checkout metadata, so a customer switching plan in the billing portal would keep the old plan's entitlements (or lose them); (c) during webhook-secret rotation Stripe sends several `v1` signatures and only the last was checked, so valid events would be rejected | Medium | Period read from items as well; plan derived from the subscription's price (metadata only as fallback; unknown plans are acknowledged and ignored); a signature is valid if any `v1` matches. Four tests, each checked to fail without its fix. The live harness (`tests/e2e/stripe-live.ts`) will check these against the real service once a test key is available |

## Open findings and accepted risks

Ordered by what I would do first.

1. **Rate limits are per IP only.** With `REDIS_URL` set they are shared by every replica (tested against a real Redis with two app instances); without it each instance counts separately. While Redis is unreachable (at start-up or mid-run) they fall back to **per-instance counting**, so protection weakens but is never removed and requests never fail. There is no per-account login throttle beyond the IP limit (Firebase applies its own sign-in protections).
2. **Room codes are capabilities.** A 6-character code from a 32-letter alphabet is about 30 bits; anyone with the code can join (by design). Unknown-code lookups are now budgeted **per user**: 10 misses per 10 minutes across REST and socket joins together, then `429 RATE_LIMITED` (even for a correct code) until the oldest miss ages out; successful lookups never count (`rooms.test.ts`, checked to fail without the guard). The budget is in memory, so with N API replicas an attacker gets up to N× it, and it is per *account*, so an attacker with many accounts multiplies it again; account creation needs a verified email. Longer codes for sensitive rooms remain an option.
3. **Content-Security-Policy is now shipped on the web and admin containers** (`docker/nginx-spa.conf.template`): scripts only from the app's own origin and `apis.google.com`, no `unsafe-eval`, no inline scripts, no plugins, no framing, `base-uri`/`form-action` locked to self. Both apps' production builds run their whole browser suites under that exact text, and a test proves an injected inline script/handler is blocked (`npm run e2e:csp`, in CI); real Firebase email/password sign-in was also run under it by hand with zero violations. Known looseness: `style-src` allows inline styles (React/Tailwind style attributes), and `img-src` allows any https host because cover art can come from anywhere. **Google sign-in:** the provider is enabled in the Firebase project, and a real-browser run opens the Google popup under the policy to Google's account chooser with zero violations; completing a Google login is manual and has not been automated. **Not verified:** any third-party script you add later (extend `CSP_CONNECT_EXTRA`/the template). Violations are not reported anywhere (no `report-uri`), so a policy that breaks a feature shows up as that feature failing.
4. **Dependency advisories.** `npm audit --omit=dev --audit-level=high` is now a CI gate for the backend, web and admin. `@grpc/grpc-js` (pulled in by `firebase` → Firestore, which the apps never import: only `firebase/app` and `firebase/auth` are used, and gRPC is absent from the shipped bundles) was flagged high; Firebase still pins the vulnerable range, so web and admin carry an npm `overrides` entry forcing a patched `@grpc/grpc-js`. Remove the override once Firebase ships a fixed range. Dev-only advisories (lint tooling) are not gated. Production dependencies currently have **no** known advisories.
5. **Media location.** With the default local driver, uploaded audio sits on the API host: back it up, and note a compromised API host exposes it. `STORAGE_DRIVER=s3` moves it to a bucket; give the API credentials scoped to that one bucket (get/put/delete/head on `audio/*`), keep the bucket private, and prefer an IAM role to long-lived keys. The S3 driver has only been tested against a fake S3, not a real provider.
6. **Single signing secret, no rotation overlap.** Rotating `JWT_ACCESS_SECRET` signs everyone out at once (acceptable at this scale; a key-id scheme would allow graceful rotation).
7. **Forgot-password timing.** The response is identical for existing and unknown emails, but the work done differs slightly, so a patient attacker could measure a difference. Low risk behind the rate limit.
8. **Account suspension is not instantaneous for an already-connected socket or an unexpired 15-minute access token.** New requests after the token expires, and every socket (re)connect, re-check the database.
9. **Mobile.** Release builds are signed with your upload key from a git-ignored `key.properties` (or CI secrets); without one they fall back to the debug key with a loud build warning, and Play rejects them. Tokens are stored in the platform keystore (`flutter_secure_storage`), but there is no root/jailbreak detection or certificate pinning. Cleartext HTTP is allowed only in the debug manifest. Nothing here has been run on a device.
10. **Skip limits rely on client honesty.** The server enforces 6 skips/hour for free plans, but only for stream-link requests marked `reason=skip`; a modified client can omit the marker. Choosing a specific song is deliberately unlimited, so this is a product limit, not a security boundary.
11. **Real integrations are untested** against Firebase, Stripe and FCM: a mistake in an assumption about their behaviour would not have been caught.

## What to do before launch

* Run the CI pipeline and fix anything it finds; it is the first real build of the Docker images.
* Restrict the Firebase web API key to your domains; turn on Firebase email-enumeration protection.
* Add a Redis-backed rate limiter if you run more than one API instance.
* Commission an independent penetration test, with the payment and account-recovery flows in scope.

## Reporting a vulnerability

See [SECURITY.md](../../SECURITY.md). It has a placeholder for the private reporting channel, which you must set before the repository is public.
