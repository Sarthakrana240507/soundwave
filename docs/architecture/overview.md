# SoundWave architecture

A modular monolith API, two React apps, and a Flutter app, sharing one MongoDB database. This document records the decisions that are not obvious from reading the code, and why they were made.

```
backend/            Node.js · Express 5 · TypeScript · Mongoose · Socket.IO
frontend/web        React 19 · Vite · Tailwind · TanStack Query   (listener app)
frontend/admin      React 19 · Vite · Recharts                    (admin + artist studio)
frontend/mobile     Flutter · BLoC/Cubit · GoRouter · GetIt · Dio  (listener app)
docker/ .github/    deployment and CI
docs/api            OpenAPI 3.1 + Postman, GENERATED from the code (npm run docs:gen)
legacy/             archived first prototype, reference only
```

## Backend layering

`Routes → Middleware → Controllers → Services → Repositories → Models`

* **Controllers** only translate HTTP to a service call and back. **Services** hold the rules. Cross-cutting concerns (auth, validation, sanitising, rate limits, request ids) are middleware.
* Every request body, query and param is validated by a **zod schema, strictly** (`.strict()`), so unknown fields are rejected. This is what stops a client from choosing its own role, price, redirect URL or user id.
* The OpenAPI document and Postman collection are **generated from the real router tree and the same zod schemas**, so they cannot drift from the code. CI fails if they are stale.
* Errors have one shape (`{ success:false, error:{ code, message, details? } }`) with stable machine-readable codes the clients branch on (`VERSION_CONFLICT`, `PREMIUM_REQUIRED`, `ROOM_FULL`, …). Internal errors never leak details.

## Identity and sessions

```mermaid
sequenceDiagram
  participant C as Client
  participant F as Firebase
  participant A as API
  C->>F: sign in (email/password or Google)
  F-->>C: ID token
  C->>A: POST /auth/login {idToken}
  A->>F: verify token
  A-->>C: access JWT (15 min) + refresh token
  Note over C,A: web: refresh token in an HttpOnly SameSite=Strict cookie (+ CSRF header)<br/>mobile: refresh token in secure storage
```

* **Firebase holds the credentials; the API never sees a password.** The API issues its own short-lived JWT so it does not call Firebase on every request.
* **Refresh tokens are opaque, stored only as a SHA-256 hash, and rotated atomically.** Presenting an already-used token is treated as theft and revokes the whole token family.
* **Roles come only from the signed token or the database, never from request input.** Suspending a user takes effect when their access token next refreshes (≤15 minutes) and whenever a socket (re)connects, which re-checks the database. An already-connected socket is not dropped the instant an account is suspended.

## Streaming and entitlements

* Audio is served from the API at `/songs/:id/stream` with **HTTP Range** (206/416). The URL is **HMAC-signed, bound to the user, and valid for 5 minutes**; the clients ask for a fresh one when a track starts.
* **Entitlements (premium-only tracks, quality, downloads, room hosting) are decided on the server from the user's stored plan.** A client claiming to be premium changes nothing.
* A pending (unmoderated) track can be streamed only by admins and its own artist; this is checked against the database, not the token.
* Plans change **only** through a verified payment webhook (HMAC signature, replay window, idempotent by event id, out-of-order safe) or an admin grant. Checkout creates a hosted payment page; it never changes a plan.

## Data and consistency

* **Keyset (cursor) pagination** everywhere: stable under inserts, no deep-skip cost.
* **Playlists use optimistic concurrency.** Every playlist has a `version`; edits carry the version they were based on, the write is conditional on it, and a stale write returns `409 VERSION_CONFLICT` with the current version. Clients apply edits optimistically, serialise them, and reload the server's truth on a conflict. Concurrent editors cannot silently overwrite each other.
* **Idempotency** is built into anything a retry could duplicate: likes, follows, notifications (idempotency keys), payment events, listening-history events (`clientEventId`).
* **Search** is regex ranking plus edit-distance typo tolerance over a bounded candidate pool. It is deliberately simple and **not a search engine**; at large catalogue sizes it should be replaced by Atlas Search / Elasticsearch.
* **Recommendations** blend a time-decayed taste profile, content and item-to-item collaborative candidates, and skip/repeat/time-of-day signals, then re-rank for diversity (max 3 per artist) with human-readable reasons, falling back to popularity for new users. Daily mixes are deterministic per user and day.

## Background work and real-time

* **Durable job queue in MongoDB** (atomic claim, retry with backoff, stale-lock recovery, dedupe keys) for email and push, so a crash never loses a notification and there is no extra infrastructure. It is not meant for very high throughput.
* **Listening rooms** (Socket.IO): the server is the single source of truth for playback (`{song, isPlaying, positionMs, updatedAtServer, revision}`). Clients estimate the clock offset with `time:sync` pings, compute `position = stored + (serverNow − updatedAtServer)`, and correct drift only when it is audible. Revisions make late or duplicate broadcasts harmless; a join/reconnect returns the full state. Only the host can control playback, enforced by the server. A Redis adapter lets rooms span API instances.

## Client architecture

* **Web/admin:** TanStack Query for server state, a single Axios instance with a single-flight token refresh (concurrent 401s share one refresh, so rotation never trips reuse detection).
* **Flutter:** Clean Architecture per feature (`domain` → `data` → `presentation`), BLoC/Cubit for state, GetIt for wiring. Pure logic is kept free of Flutter and the network so it can be tested exactly: the play queue, the room sync planner, the download manager, the notification router. The audio engine sits behind an interface so tests use a fake.
* **Offline downloads:** the server authorises each download (plan, per-device quota); the client downloads with resumable Range requests into app-private storage, bound to the signed-in account, with a 30-day license renewed when online and revoked by the server if the plan lapses.

## Known limitations (also in the README)

* Media lives behind a `StorageProvider` interface with two drivers: a local directory (default) and any S3-compatible bucket (`STORAGE_DRIVER=s3`). The S3 driver is tested against an in-process fake, **not yet against a real provider**. The API always streams the bytes itself (so signed URLs, entitlement checks and Range still apply); the bucket is never exposed to clients. Cloudinary is not implemented.
* No formal security review, load testing or performance measurement has been done.
* Real Firebase, Stripe, SMTP and FCM have never been exercised (no credentials in the development environment).
* The Flutter app has not been run on a device; iOS has never been built.
* Free-plan skip limits are enforced server-side only for requests marked as skips; a modified client can avoid the marker.
