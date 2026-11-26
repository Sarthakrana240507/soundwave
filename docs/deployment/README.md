# Deploying SoundWave

This guide takes you from a clean server to a running stack, and says plainly what has and has not been verified.

## What is verified, and what is not

| Piece | Status |
|---|---|
| Backend production build (`npm run build`) and the compiled server (`node dist/server.js`): starts, connects to MongoDB, `/health/ready` is green, Swagger is hidden, exits 0 on SIGTERM | **Run and checked** on a development machine |
| Web and admin production builds with the Dockerfile's inputs; the test-only login helper is absent from the bundles | **Run and checked** |
| `docker/docker-compose.yml` parses; every variable it uses is documented; only web and admin ports are published | **Checked statically** |
| The three Docker images, the nginx `/api` proxy and SPA fallback, the API container (starts against a real MongoDB, `/health/ready`, non-root, exits 0 on SIGTERM), and the Compose file (valid with a full environment, refuses an empty one) | **Run in CI on every push** (GitHub Actions, all jobs green on the first full run) |
| A full `docker compose up` of the whole stack (MongoDB with auth, Redis with a password, API, web and admin together): ready through the web proxy with MongoDB and Redis both connected, admin reaches the same API, MongoDB/Redis/API ports not exposed to the host, and the API recovers after a restart | **Run in CI on every push** (it found and fixed a real start-up crash) |
| S3-compatible storage driver | Tested end to end (upload, Range streaming, delete, outage handling) against an in-process **fake** S3; **not** run against a real bucket |
| Real Razorpay/Stripe checkout and webhooks, SMTP, APNs | **Not verified**: they need your credentials. The code paths exist and report "not configured" instead of faking success |
| Android release build and signing, iOS build | **Not done** (see "Mobile apps") |

## Topology

```
Internet ──► TLS terminator / load balancer (you provide)
                 │
        ┌────────┴─────────┐
        ▼                  ▼
   web  :8080          admin :8081          (nginx: static app + reverse proxy)
        │  /api, /socket.io     │
        └────────┬──────────────┘
                 ▼
              api :4000  (private)
              ┌──┴───┐
              ▼      ▼
           mongo   redis        (private, password-protected, volumes)
```

* The apps call the API on **their own origin** (`/api/v1`). The refresh-token cookie is `SameSite=Strict`, which only works same-site, so the bundled nginx proxies `/api/` and `/socket.io/` to the API. Do not expose the API on a different site and point the browsers at it.
* Only the web (8080) and admin (8081) ports are published. MongoDB, Redis and the API are not reachable from outside the Docker network.
* Terminate TLS in front of nginx (a cloud load balancer, Caddy, Traefik…). The API sets `Strict-Transport-Security`, so serve HTTPS only.
* Behind **one** proxy (the bundled nginx) leave `TRUST_PROXY=1`. If a TLS load balancer sits in front of nginx, set `TRUST_PROXY=2`. A wrong value makes every user share one IP for rate limiting, or lets clients forge their address.

## 1. Accounts you need

1. **Firebase project** (Authentication): enable Email/Password and, if you want it, Google. Create a *web app* in the project and copy its config. Create a **service account** key (Project settings → Service accounts) and keep that JSON secret.
2. **Razorpay** (India) or **Stripe** (only if you want paid plans): one recurring plan per tier (Premium, Family, Student), then a webhook endpoint (step 4).
3. **SMTP** (optional but recommended): without it, verification and password-reset emails are not sent.

## 2. Configure

```bash
cp docker/.env.example docker/.env
```

Fill in `docker/.env` (git-ignored):

| Variable | How to get it |
|---|---|
| `PUBLIC_WEB_URL`, `PUBLIC_ADMIN_URL` | The https URLs users will open |
| `MONGO_PASSWORD`, `REDIS_PASSWORD` | `openssl rand -hex 24` (URL-safe: they go inside connection strings) |
| `JWT_ACCESS_SECRET`, `STREAM_URL_SECRET` | `openssl rand -base64 48` each, **different** values. The API refuses to start in production with the `change-me` placeholders |
| `FIREBASE_SERVICE_ACCOUNT_BASE64` | `base64 -i serviceAccount.json \| tr -d '\n'` |
| `VITE_FIREBASE_*` | The Firebase *web app* config. These are public identifiers, compiled into the JavaScript |
| `SMTP_*` | Your mail provider |
| `RAZORPAY_*`, or `STRIPE_*` + `PAYMENT_WEBHOOK_SECRET` + `CHECKOUT_*` + `BILLING_RETURN_URL` | Razorpay / Stripe dashboard (step 4) |

Compose refuses to start if a required secret is missing. Leave optional values blank to keep a feature off: blank means "not set", and the API will answer `503 … not configured` for that feature rather than pretending.

## 3. Start

```bash
docker compose -f docker/docker-compose.yml --env-file docker/.env up -d --build
curl -fsS https://<PUBLIC_WEB_URL>/api/v1/health/ready      # {"status":"ready","checks":{"mongo":true,"redis":true}}
```

Create your first administrator: sign up in the web app, verify the email, then

```bash
docker compose -f docker/docker-compose.yml exec api node dist/scripts/make-admin.js you@example.com
```

Sign in to the admin studio at `PUBLIC_ADMIN_URL`. (Existing sessions pick up the role at the next token refresh.)

Optional demo content (synthetic CC0 audio, **not for production data**):
`docker compose -f docker/docker-compose.yml exec api node dist/scripts/seed.js`

## 4. Payments

SoundWave sells subscriptions through **Razorpay** (India: INR, UPI AutoPay, cards, netbanking) or **Stripe** (where Stripe is available). `PAYMENT_PROVIDER` picks one; left blank it uses Razorpay if its keys are set, else Stripe, else payments stay off (the apps say "not available yet" instead of faking it). Plans change **only** when a verified webhook arrives (idempotent, out-of-order safe).

### Demo SMTP account (real SMTP, nothing delivered)

`cd backend && npx tsx tests/e2e/smtp-demo-account.ts` creates a throwaway [Ethereal](https://ethereal.email) account and writes it into `backend/.env` (only if no SMTP is configured yet). It speaks real SMTP, so the app's actual mail code runs, but messages are never delivered: read them on ethereal.email. Check it with `npx tsx tests/e2e/smtp-live.ts`. Ethereal is a third-party service, so keep it to test sign-ups, and replace it with a real provider (Gmail App Password for small tests; Brevo, Amazon SES or Resend for real users, with SPF/DKIM on your domain) before launch.

### Demo mail and demo payments (no account needed; development only)

`MAIL_DEMO=true` keeps outgoing email in an in-memory inbox page (`/__demo/mail`) instead of sending it: for development with no SMTP account. It has no login and shows everyone's email, so the API **refuses to start with it when `NODE_ENV=production`**; it is deliberately absent from `docker/.env.example` and the compose file.

`PAYMENT_DEMO=true` runs a built-in imitation of Razorpay (a practice payment page plus a stand-in API) so the whole flow can be tried without keys: see the README. It simulates money only, labels every page and both apps as a demo, and **the API refuses to start with it when `NODE_ENV=production`** (it is not in `docker/.env.example` or the compose file on purpose). It overrides any real Razorpay keys while on, so real credentials are never used with it.

### Razorpay (default for India)

1. In the Razorpay dashboard (start in **Test mode**) generate API keys. Put `RAZORPAY_KEY_ID` (`rzp_test_…`) and `RAZORPAY_KEY_SECRET` in `docker/.env`.
2. Create three monthly **Plans** in INR: Premium ₹119, Family ₹179, Student ₹59 (the amounts the apps display, from `entitlement.service.ts`; if you change one, change it in both places). Put their ids (`plan_…`) in `RAZORPAY_PLAN_PREMIUM`, `RAZORPAY_PLAN_FAMILY`, `RAZORPAY_PLAN_STUDENT`. Or let `cd backend && npx tsx tests/e2e/razorpay-live.ts` create the test plans for you.
3. Add a webhook (Dashboard → Account & Settings → Webhooks) with URL `https://<PUBLIC_WEB_URL>/api/v1/webhooks/razorpay`, a secret you invent (≥16 characters, put it in `RAZORPAY_WEBHOOK_SECRET`) and the events `subscription.authenticated`, `.activated`, `.charged`, `.pending`, `.halted`, `.cancelled`, `.completed`, `.paused`, `.resumed`, `.updated`.
4. How it behaves: "Subscribe" creates a Razorpay Subscription and sends the customer to its hosted page; the plan switches on once Razorpay reports it `active`. There is **no customer billing portal** in Razorpay, so the apps offer **Cancel subscription** (stops renewal; the plan runs to the end of the paid period). A failed charge keeps access during Razorpay's retries (`pending`), and `halted`/`cancelled`/`completed` drop the user to Free. Razorpay's webhook signature has **no timestamp**, so replays are blocked by event-id idempotency and ordering instead.
5. **Going live** needs Razorpay account activation (KYC) and live keys; recurring UPI mandates have their own limits and notification rules (see Razorpay's documentation). Nothing here has been run against live mode.

### Stripe (optional)

1. Create three recurring Prices and put their ids in `STRIPE_PRICE_PREMIUM`, `STRIPE_PRICE_FAMILY`, `STRIPE_PRICE_STUDENT`. A plan with no price id shows as "Not available yet" in the apps.
2. Add a webhook endpoint `https://<PUBLIC_WEB_URL>/api/v1/webhooks/payments` for the events `customer.subscription.created`, `.updated`, `.deleted`. Put its signing secret in `PAYMENT_WEBHOOK_SECRET` (≥16 characters).
3. Set `STRIPE_SECRET_KEY`, and the redirect pages you control: `CHECKOUT_SUCCESS_URL`, `CHECKOUT_CANCEL_URL`, `BILLING_RETURN_URL`.
4. Test in Stripe's test mode first; this integration has not been exercised against Stripe (`tests/e2e/stripe-live.ts` exists for when you have a test key).

## 5. Operations

**Backups.** All state is in three places: the `mongo-data` volume (everything relational), the `media` volume (uploaded audio), and Redis (cache and sockets only; safe to lose).
```bash
docker compose -f docker/docker-compose.yml exec -T mongo sh -c 'mongodump -u soundwave -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin --archive --gzip' > soundwave-$(date +%F).archive.gz
```
Back up the `media` volume too, and **test a restore** before you rely on it.

**Updating.** `git pull && docker compose … up -d --build`. The API shuts down gracefully on SIGTERM, so a rolling restart does not drop in-flight requests.

**Logs.** Structured JSON on stdout (`docker compose logs -f api`). Every response carries `X-Request-Id`; include it when reporting a problem. Authorization headers and cookies are redacted from logs.

**Scaling out.** Run more `api` replicas behind nginx's upstream. Redis is already used for the Socket.IO adapter, so listening rooms work across instances. HTTP rate limits are **shared across replicas through Redis** (per-instance memory if `REDIS_URL` is unset). If Redis is unreachable, whether at start-up or mid-run, they fall back to per-instance counting: protection weakens to N× but never disappears, and an outage never takes the API down. **Uploaded audio is on local disk by default**: with more than one API node, either share a volume or set `STORAGE_DRIVER=s3` (with `S3_BUCKET`, `S3_REGION`, and for non-AWS providers `S3_ENDPOINT`, plus `S3_FORCE_PATH_STYLE=true` for MinIO). Any S3-compatible service works in principle (AWS S3, Cloudflare R2, MinIO, Backblaze B2, DigitalOcean Spaces), but the driver has **not been run against a real one**; try it with a throwaway bucket first. Existing local files are not migrated: copy `audio/*` from the media volume into the bucket (same keys) before switching. Cloudinary is not implemented.

## 6. Hardening checklist before real users

* [ ] HTTPS everywhere; `TRUST_PROXY` matches your proxy chain.
* [ ] Firewall: only 80/443 (to your TLS terminator). Do not publish 27017, 6379 or 4000.
* [x] `Content-Security-Policy` is built into the web/admin images (see docs/security). It frames your Firebase auth domain automatically (taken from `VITE_FIREBASE_AUTH_DOMAIN` at build time). If you add a third-party origin the browser must call (an error tracker, say), set `CSP_CONNECT_EXTRA` on the web/admin containers to the space-separated origins; do not loosen `script-src`. If you serve the apps somewhere other than the bundled nginx, you must send an equivalent policy yourself.
* [ ] Scheduled MongoDB backups, restore tested.
* [ ] Firebase: restrict the web API key to your domains; enable email-enumeration protection.
* [ ] Rotate `JWT_ACCESS_SECRET` / `STREAM_URL_SECRET` if ever exposed (this signs everyone out and invalidates stream links).
* [ ] Review `docs/security` once it exists; a formal security review has **not** been done.

## Mobile apps

Point the app at your public API with a build-time define (no secrets; Firebase values are public identifiers):

```bash
cd frontend/mobile
flutter build apk --release \
  --dart-define=API_BASE_URL=https://app.example.com \
  --dart-define=FIREBASE_API_KEY=… --dart-define=FIREBASE_APP_ID=… \
  --dart-define=FIREBASE_PROJECT_ID=… --dart-define=FIREBASE_MESSAGING_SENDER_ID=… \
  --dart-define=GOOGLE_SERVER_CLIENT_ID=…      # only if you offer "Continue with Google"
```

Without the Firebase values the app still runs, but sign-in and push report that they are not configured.

**Release signing (Android).** Create an upload key once and keep it, and its passwords, somewhere safe (a password manager plus an offline backup):

```bash
keytool -genkeypair -v -keystore ~/soundwave-upload.jks -keyalg RSA -keysize 2048 -validity 10000 -alias upload
cp frontend/mobile/android/key.properties.example frontend/mobile/android/key.properties   # git-ignored; fill in the path and passwords
cd frontend/mobile && flutter build appbundle --release --dart-define=...                  # the .aab you upload to Play
```

In CI, set `SW_UPLOAD_STORE_FILE`, `SW_UPLOAD_STORE_PASSWORD`, `SW_UPLOAD_KEY_ALIAS` and `SW_UPLOAD_KEY_PASSWORD` instead of the file. Turn on **Play App Signing** when you create the app in the Play Console, so Google holds the real app-signing key and a lost upload key can be reset. Without a key, release builds fall back to the debug key and Gradle prints `WARNING: no upload key …`; Play rejects such builds. Verified: with a throwaway key the release APK is signed by exactly that certificate, and without one by the Android debug certificate (checked with `apksigner`).

Known gaps: cleartext HTTP is enabled **only** in the debug manifest, and iOS has never been built (it needs a Mac with Xcode, CocoaPods and an Apple developer account; push also needs an APNs key uploaded to Firebase). The debug APK builds in CI.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| `docker compose` says `required variable … is missing` | A secret in `docker/.env` is blank. That is the safety check working |
| API exits at start with `Invalid environment configuration` | The message names the offending variables. Remember blank means unset, and secrets need ≥32 characters |
| API exits with `Refusing to start in production with placeholder secrets` | You kept a `change-me` value |
| Login works, then the session drops after ~15 minutes | The browser is on a different site than the API (cookie is `SameSite=Strict`). Serve the app and API from the same origin through the bundled nginx |
| Every user is rate-limited together | `TRUST_PROXY` is lower than your real proxy count |
| Listening rooms disconnect behind a load balancer | The balancer must allow WebSocket upgrades and long idle timeouts on `/socket.io/` |
| Music fails to start, or fails when seeking in a long track | Stream links expire after `STREAM_URL_TTL_SECONDS` (default 300). The apps request a fresh link when a track starts; a seek on a very long track after the link expired may need the track restarted. Also check the server's clock |
