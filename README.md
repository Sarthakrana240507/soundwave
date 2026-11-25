# SoundWave

Music streaming & discovery platform (monorepo). **Status: in active development — see "Build status".**

```
backend/            Node.js + Express + TypeScript modular monolith (MongoDB, Redis, Socket.IO)
frontend/mobile/    Flutter app (Clean Architecture + BLoC) — in progress, see status table
frontend/web/       React + TS + Vite listener web app
frontend/admin/     React + TS admin / artist studio
database/ docs/ docker/ postman/ .github/   supporting assets
legacy/             Archived JS prototype (reference only; see git tag `legacy-baseline`)
```

## Build status (verified, not aspirational)

| Phase | Status |
|---|---|
| 1 Monorepo + tooling | Done: backend, web, admin and mobile projects, lint/type/test scripts, CI workflow (`.github/workflows/ci.yml`) |
| 2 Backend foundation | Done: env validation, pino logging, Helmet/CORS/rate-limit, NoSQL sanitiser, error envelope, health checks, JWT/RBAC middleware |
| 3 Database | Done: all 19 Mongoose models, indexes, unique constraints, seed script (synthetic CC0 audio, demo only) |
| 4 Authentication | Done and tested with a fake identity provider/mailer. NOT yet verified against real Firebase/SMTP (needs credentials) |
| 5 Music catalog | Done: genres/artists/albums/songs read APIs (keyset pagination), artist+admin upload with magic-byte validation and moderation, signed + Range streaming, entitlement check, seed (synthetic CC0 audio), `make-admin` script. Storage: local directory (default) or any S3-compatible bucket (`STORAGE_DRIVER=s3`; tested against a fake S3, not a real provider); Cloudinary not implemented |
| 8-9 Playlists, library, history, search, recommendations | Done and tested. Search is regex + edit-distance fuzzy over a bounded pool (no dedicated engine). No Redis caching yet |
| Social, notifications, downloads, subscriptions, admin, realtime rooms | Done and tested: follow graph + activity feed, durable job queue (email/push), FCM + SMTP providers (skip cleanly when unconfigured), entitlement-checked downloads, signed payment webhooks, admin console APIs, Socket.IO rooms with Redis adapter |
| API docs | `docs/api/openapi.json` + Postman collection are generated from the live routes/validators (`npm run docs:gen`); Swagger UI at `/api/docs` outside production |
| Web app (`frontend/web`) | Built and verified: 40 unit/component tests + 12 Playwright E2E tests against the real backend (in-memory DB, fake identity provider). Subscribe / Manage-billing UI wired to checkout. Firebase sign-in itself is NOT verified (needs your Firebase project) |
| Studio (`frontend/admin`) | Built and verified: admin dashboard with validated-palette charts, song moderation, upload, artists/albums/genres, users, reports, subscriptions, audit log, plus an artist workspace. 16 unit tests + 9 Playwright E2E tests (incl. artist→admin→listener publishing). Not yet: Firebase sign-in against a real project |
| Flutter app (`frontend/mobile`) | **Feature-complete for the planned scope; not yet run on a device.** 282 `flutter test` tests (+2 opt-in live tests), `flutter analyze` clean. Built: auth (Firebase → backend session, secure token storage), home/recommendations, search, album/artist/genre, liked songs, playlists (optimistic, version-conflict aware), full player with background audio and queue persistence, **offline downloads** (server-authorised, resumable, per-account, license-checked; not on web), **listening rooms** (Socket.IO, server-authoritative sync with drift correction and reconnect), **friends feed, profiles, follow**, **notification inbox** with unread badge (polled every 60 s), **settings** (profile edit, privacy, notification preferences, delete account). **Android debug APK builds** (`flutter build apk --debug`); after fixing a Kotlin/Gradle mismatch and removing 8 unused plugins. **Verified on an Android emulator (Pixel 8, Android 17):** the app installs, signs in against the real API, shows the personalised home screen, **plays audio, keeps playing in the background, and shows a media notification** (found and fixed a bug there: stream links stamped with an unreachable server address); a **free** account is told offline downloads are Premium; a **premium** account downloads a song to app-private storage (separate folder per account) and **plays it with the backend completely stopped**; and it **joins a listening room and follows the host's play, pause, resume and seek within about 1 to 2 seconds**. **With real Firebase on the phone** (sign-in through the app, not the test harness): the app signs in, asks Android for notification permission, registers its push token, and a **real push sent by the server through Firebase Cloud Messaging arrives and tapping it opens the follower's profile**. **Not verified:** a physical phone, Google sign-in, iOS (needs Xcode), real Firebase sign-in, **push notifications** (FCM code is written and only activates when the build has a Firebase project; never exercised), Android release signing. The Playwright suite on the Flutter web build (`frontend/mobile/e2e`) is **not passing** (browser text-entry flake); see its README |
| Payments (Phase 13) | **Razorpay Subscriptions (INR; Stripe's availability excludes India) and Stripe Checkout are built and tested against fakes of the providers** (`POST /subscriptions/checkout`, `/cancel`, `/portal`; server-side plan ids/prices; no double subscriptions; plan changes only via the signed webhook; apps show rupees and an in-app cancel for Razorpay). **Never exercised against real Razorpay or Stripe**: needs test keys, plan ids and a webhook endpoint (live harnesses exist: `tests/e2e/razorpay-live.ts`, `stripe-live.ts`). Free-plan skip limits (6/hour) are enforced by the server when a client marks a link request as a skip (`?reason=skip`; web and Flutter do on Next); a modified client can avoid the marker, so this limits the app's own skipping, not a determined bypass |
| Deployment (Phase 15) | Dockerfiles (API; web/admin via nginx with the `/api` + WebSocket proxy), `docker/docker-compose.yml`, CI pipeline, and `docs/deployment/README.md`. The compiled API was started and health-checked by hand and the web/admin production builds verified, and **CI now builds the three Docker images, starts the API container against a real MongoDB (ready, non-root, graceful shutdown) and checks the nginx proxy on every push, all passing**; **a CI job also runs the whole `docker compose` stack together (authenticated MongoDB, password-protected Redis, API, web, admin) and checks it end to end, passing** |
| Security & performance (Phase 14) | A developer security review is in `docs/security` (fixed: password reset left sessions alive; placeholder secrets accepted in production; unusable `.env.example`; hard-coded proxy trust). **Not** a penetration test. A repeatable load harness (`npm run perf`) found and fixed a 12× slowdown in the catalogue lists (missing `_id` in index sort); search was made ~40% faster under load by hydrating only the visible page and still takes ~20 ms/request: confirmed with `explain` to be a database scan (up to all 30,000 titles) that only a real search index (Atlas Search/Elasticsearch) removes. Single-machine numbers, not capacity planning |
| Multi-instance rooms | Listening rooms across several API instances now work through the Redis adapter, **tested with two real Socket.IO servers sharing a real Redis** (presence, queue and playback cross instances). The test found and fixed a bug where the adapter's Redis subscriptions silently failed at start-up, which would have broken this in production |
| Rate limiting | HTTP rate limits are shared across API replicas via Redis (tested against a real Redis server with two simulated replicas); in-memory without `REDIS_URL`, and per-instance (still enforced) while Redis is unreachable. A start-up crash when the API booted before Redis was found by CI and fixed |
| Configuration | `.env.example` now loads as-is (blank = unset; this was previously broken: `cp .env.example .env` made the server refuse to start) and production refuses the example's placeholder secrets. Covered by tests |

## Documentation

* [Architecture and design decisions](docs/architecture/overview.md)
* [Testing: what is covered, how to run it, known gaps](docs/testing/README.md)
* [Security review](docs/security/README.md): controls, findings fixed, and open risks (a developer review, not an audit)
* [Performance](docs/testing/performance.md): measured latency and throughput, and how to reproduce it
* [Deployment guide](docs/deployment/README.md): environment, Docker, payments (Razorpay/Stripe), Firebase, backups, hardening checklist
* API reference: `docs/api/openapi.json` (OpenAPI 3.1) and `postman/SoundWave.postman_collection.json`, generated from the code

## Try it in two minutes (no MongoDB, no Firebase)

Demo mode runs the **real** API on an in-memory database with a fake sign-in and the seeded catalogue. Everything resets when you stop it.

```bash
cd backend && npm install && npm run demo            # terminal 1: prints the demo accounts
cd frontend/web && npm install && VITE_E2E=true npm run dev        # terminal 2: http://localhost:5173
# admin studio:  cd frontend/admin && npm install && VITE_E2E=true npm run dev   → http://localhost:5174
# phone/emulator: flutter run --dart-define=SW_E2E=true --dart-define=API_BASE_URL=http://<your-computer>:4000
```

Sign in with `listener@demo.test`, `premium@demo.test`, `artist@demo.test` or `admin@demo.test`, password `Demo-pass-123!`. Demo mode is **for trying the app only**: it lives in `backend/tests/`, is not included in the Docker image, and its fake sign-in must never be exposed to a network.

## Backend quickstart

```bash
cd backend
cp .env.example .env     # then set MONGODB_URI and replace the two change-me secrets (optional settings may stay blank)
npm install
npm run dev              # needs MongoDB (local or Atlas); Redis optional
npm test                 # uses mongodb-memory-server, no external services
```

## Try the purchase flow with no payment account (demo payments)

`PAYMENT_DEMO=true` turns on a built-in **imitation of Razorpay**: Subscribe sends you to a practice payment page (clearly labelled DEMO) where you can simulate a successful or failed payment, then renewals, failed renewals and cancellation. It fills in fake credentials and plans by itself, sells in rupees, and the plan switches on through the **real signed-webhook handler**, so you see the true behaviour (idempotency, ordering, grace period). It simulates money only, never contacts Razorpay, and **the server refuses to start with it in production**.

```bash
cd backend && PAYMENT_DEMO=true DEMO=1 npx tsx tests/e2e/server.ts   # terminal 1: in-memory data, fake sign-in, demo payments
cd frontend/web && VITE_E2E=true npm run dev                          # terminal 2: open the app, Premium page
```

**Demo inbox (no SMTP account needed).** With `MAIL_DEMO=true` the API keeps outgoing email in memory instead of sending it, and shows it at `/__demo/mail`: register, then open the inbox to click the verification link (the apps point you there). It is for development only: the page has **no login** and lists everyone's email, including password-reset links, so the server **refuses to start with it in production** and you must never expose a dev server that runs it. Use it with real Firebase too (`MAIL_DEMO=true npm run dev` in `backend`); the links it shows are the real Firebase ones.

It is a demo, not a model of Razorpay: it proves our code, not that Razorpay accepts it (that needs the real test keys, see the deployment guide).

## Flutter live test (rooms)

`frontend/mobile/test/live/rooms_live_test.dart` runs the real socket gateway and room logic for a host and a listener against the real backend. It is skipped unless `SW_LIVE_API` is set:

```bash
cd backend && PORT=4010 npx tsx tests/e2e/server.ts            # terminal 1
cd frontend/mobile && SW_LIVE_API=http://localhost:4010 flutter test test/live   # terminal 2
```

## Web app quickstart

```bash
cd frontend/web
cp .env.example .env      # Firebase web config (see docs); API is proxied to :4000 in dev
npm install
npm run dev               # needs the backend running
npm test                  # unit/component tests
npm run e2e               # Playwright; boots a test backend + dev server itself
```
