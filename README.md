# SoundWave

Music streaming & discovery platform (monorepo). **Status: in active development — see "Build status".**

```
backend/            Node.js + Express + TypeScript modular monolith (MongoDB, Redis, Socket.IO)
frontend/mobile/    Flutter app (Clean Architecture + BLoC)          — not started
frontend/web/       React + TS + Vite listener web app               — not started
frontend/admin/     React + TS admin / artist dashboard              — not started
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
| 6+ | Not started |

## Backend quickstart

```bash
cd backend
cp .env.example .env     # fill in secrets
npm install
npm run dev              # needs MongoDB (local or Atlas); Redis optional
npm test                 # uses mongodb-memory-server, no external services
```
