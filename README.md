# SoundWave

Music streaming & discovery platform (monorepo). **Status: in active development — see "Build status".**

```
backend/            Node.js + Express + TypeScript modular monolith (MongoDB, Redis, Socket.IO)
frontend/mobile/    Flutter app (Clean Architecture + BLoC)          — not started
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
| Flutter app | Not started |

## Backend quickstart

```bash
cd backend
cp .env.example .env     # fill in secrets
npm install
npm run dev              # needs MongoDB (local or Atlas); Redis optional
npm test                 # uses mongodb-memory-server, no external services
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
