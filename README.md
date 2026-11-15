# SoundWave

Music streaming & discovery platform (monorepo). **Status: in active development — see "Build status".**

```
backend/            Node.js + Express + TypeScript modular monolith (MongoDB, Redis, Socket.IO)
frontend/mobile/    Flutter app (Clean Architecture + BLoC) — in progress, see status table
frontend/web/       React + TS + Vite listener web app
frontend/admin/     React + TS admin / artist studio
database/ docs/ docker/ postman/ .github/   supporting assets
legacy/             Archived JS prototype (reference only; see git history `f86bb0c`)
```

## Build status (verified, not aspirational)

| Phase | Status |
|---|---|
| 1 Monorepo + tooling | Backend done; Flutter/React projects not yet initialised |
| 2 Backend foundation | Done: env validation, pino logging, Helmet/CORS/rate-limit, NoSQL sanitiser, error envelope, health checks, JWT/RBAC middleware |
| 3 Database | Done: all 19 Mongoose models, indexes, unique constraints. Seed scripts pending |
| 4 Authentication | Done and tested with a fake identity provider/mailer. NOT yet verified against real Firebase/SMTP (needs credentials) |
| 5 Music catalog | Done: genres/artists/albums/songs read APIs (keyset pagination), artist+admin upload with magic-byte validation and moderation, signed + Range streaming, entitlement check, seed (synthetic CC0 audio), `make-admin` script. **Local-disk storage only** — Cloudinary/S3 drivers not implemented |
| 8-9 Playlists, library, history, search, recommendations | Done and tested (125 tests). Search is regex + edit-distance fuzzy over a bounded pool (no dedicated engine). No Redis caching yet |
| Social, notifications, downloads, subscriptions, admin, realtime rooms | Done and tested: follow graph + activity feed, durable job queue (email/push), FCM + SMTP providers (skip cleanly when unconfigured), entitlement-checked downloads, signed payment webhooks, admin console APIs, Socket.IO rooms with Redis adapter |
| API docs | `docs/api/openapi.json` + Postman collection are generated from the live routes/validators (`npm run docs:gen`); Swagger UI at `/api/docs` outside production |
| Web app (`frontend/web`) | Built and verified: 34 unit/component tests + 12 Playwright E2E tests against the real backend (in-memory DB, fake identity provider). Firebase sign-in itself is NOT verified (needs your Firebase project). No admin UI yet |
| Studio (`frontend/admin`) | Built and verified: admin dashboard with validated-palette charts, song moderation, upload, artists/albums/genres, users, reports, subscriptions, audit log, plus an artist workspace. 16 unit tests + 9 Playwright E2E tests (incl. artist→admin→listener publishing). Not yet: Firebase sign-in against a real project |
| Flutter app (`frontend/mobile`) | **In progress.** Done and covered by 222 `flutter test` tests (+2 opt-in live tests, see below) (`flutter analyze` clean): auth (Firebase → backend session, secure token storage), home/recommendations, search, album/artist/genre pages, liked songs, premium plans screen, full player with background audio (`audio_service`/`just_audio`) and queue persistence, **playlists** (create/rename/delete, add from any song menu, drag-reorder, swipe-remove, version history, follow/copy; edits are optimistic, serialized, and reconcile with the server's version-conflict responses). **offline downloads** (server-authorised, resumable via HTTP Range, per-account, 30-day license renewed by sync; files in app-private storage; not available on web). **listening rooms** (Socket.IO; server-authoritative playback, NTP-style clock offset, drift correction, reconnect-and-resync; host controls, anyone queues). **Not done:** inviting people to a room from the app (share the code instead), social feed, notifications/FCM, settings. Downloads have never been run on a real device, and nothing yet auto-plays a downloaded song when the app starts offline with no queue. **Not verified:** Android/iOS builds and real-device audio (native config is written but has never been compiled); real Firebase sign-in. The Playwright suite on the Flutter web build (`frontend/mobile/e2e`) is **not passing** (text entry in the browser driver is flaky); see its README |

## Backend quickstart

```bash
cd backend
cp .env.example .env     # fill in secrets
npm install
npm run dev              # needs MongoDB (local or Atlas); Redis optional
npm test                 # uses mongodb-memory-server, no external services
```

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
