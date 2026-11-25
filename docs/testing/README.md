# Testing

What is tested, how to run it, and what is deliberately **not** covered.

## Run everything

| Suite | Command | What it needs | Count at last run |
|---|---|---|---|
| Backend (unit + integration) | `cd backend && npm test` | nothing: uses an in-memory MongoDB | 278 |
| Web unit/component | `cd frontend/web && npm test` | nothing | 42 |
| Admin unit/component | `cd frontend/admin && npm test` | nothing | 16 |
| Web browser E2E (incl. axe accessibility audit) | `cd frontend/web && npm run e2e` | Chromium (`npx playwright install chromium`) | 16 |
| Web browser E2E under the shipped CSP (production build) | `cd frontend/web && npm run e2e:csp` | Chromium | 15 |
| Admin browser E2E (incl. axe accessibility audit) | `cd frontend/admin && npm run e2e` | Chromium | 15 |
| Admin browser E2E under the shipped CSP | `cd frontend/admin && npm run e2e:csp` | Chromium | 12 |
| Flutter unit/BLoC/widget | `cd frontend/mobile && flutter test` | Flutter SDK | 306 (+2 skipped) |
| Flutter live contract | see below | a running test backend | 2 |
| Performance / load (HTTP, and rooms over WebSocket) | `cd backend && npm run perf` · `npm run perf:rooms` | nothing (in-memory MongoDB) | see [performance.md](performance.md) |
| Static checks | `npm run lint && npm run typecheck` (backend) · `npm run lint` (web, admin) · `flutter analyze` | | all clean |

CI (`.github/workflows/ci.yml`) runs all of the above except the Flutter live test and the failing Flutter-web browser suite, plus an Android debug build and the Docker image/compose checks.

## How the tests are built

* **Backend integration tests** drive the real Express app with Supertest against an in-memory MongoDB, with a fake identity provider and mailer. They check behaviour (status codes, state changes, what is *not* leaked), not implementation. Notable: authorisation matrices (who may stream a pending song, who may edit a playlist), idempotency and replay for webhooks, concurrent playlist edits, the recommendation engine's ranking and cold start, and the payment provider via an injected fake transport (no network).
* **Redis-backed behaviour is tested against a real `redis-server`** (started on a spare port by the test; skipped if the binary is absent, installed in CI): shared rate limits across two simulated replicas, and listening rooms across two real Socket.IO servers. The room test caught a start-up bug in the adapter wiring.
* **Query plans are tested too:** `indexes.test.ts` asks MongoDB to explain each paged list and fails if it needs an in-memory sort. (The first load test found those lists 12× slower than they should be; this keeps them fixed.)
* **Config is tested too:** the shipped `.env.example` must load through the real validator, and production refuses the example's placeholder secrets. (A blank `KEY=` once made the example unusable; this test prevents a repeat.)
* **Web/admin browser E2E** run real Chromium against the **real backend** (`backend/tests/e2e/server.ts`: in-memory DB, fake identity provider, test-only helper routes such as `/__e2e/verify`). They cover sign-up → verify → sign-in, playback, playlists, rooms with two browsers, moderation and the artist→admin→listener publishing flow. The test-only helpers are compiled out of production bundles (verified).
* **Flutter** keeps logic pure and tests it exactly: queue model, room sync planner and clock-offset estimate, download manager (resume, expired links, licensing, account isolation), optimistic playlist edits, notification routing. Widget tests cover the screens. The transport and file store are tested against a real temp directory and a server that honours HTTP Range.
* **Live contract test** (`frontend/mobile/test/live/rooms_live_test.dart`) runs the real socket gateway and room logic for a host and a listener against the real backend. It caught two defects that fake-based tests could not (an unanswered `time:sync`, and two gateways sharing a cached socket).

```bash
cd backend && PORT=4010 npx tsx tests/e2e/server.ts               # terminal 1
cd frontend/mobile && SW_LIVE_API=http://localhost:4010 flutter test test/live   # terminal 2
```

## Known gaps — read before trusting a green build

* **The Playwright suite for the Flutter *web* build (`frontend/mobile/e2e`) is not passing.** Text entry into Flutter's canvas-rendered fields is flaky in the browser driver. The app itself rendered and signed in correctly in manual runs; the suite is excluded from CI and documented in `frontend/mobile/e2e/README.md`.
* **The Flutter app has been run by hand on an Android emulator** (sign-in, home, audio playback, background playback with a media notification, the free-plan download refusal, a real download played back with the server stopped, and a listening room followed through host play/pause/resume/seek), but these are manual checks, not automated tests, and **not on a physical phone**. iOS is not built at all. Push was exercised by hand on the emulator with real Firebase (sign-in on the phone, permission prompt, token registration, a server-sent push through FCM, and tap-to-open); that run found and fixed a start-up error that only occurs when Firebase is configured. Not exercised: a physical phone, push when the app is fully closed or after a reboot, iOS/APNs.
* **Firebase is now tested live** (`cd backend && npx tsx tests/e2e/firebase-live.ts`, needs your own service-account key in `backend/.env`): register, verified-email enforcement, real ID-token login, sessions, refresh rotation, password-reset link generation and account deletion against a real project, using a throwaway user that is removed afterwards. A **real-browser** version also passes (`cd frontend/web && npx playwright test -c playwright.live.config.ts`): the web app is driven through the genuine Firebase sign-up and sign-in screens against the same project. A third run does the same through the production build under the shipped Content-Security-Policy (`npx playwright test -c playwright.live-csp.config.ts`) and found zero violations. All are manual (they need your credentials), so they are not part of CI. **Google sign-in** is enabled in the project and the web popup was verified to open on Google's account chooser (the login itself is manual). **Stripe:** a live harness exists (`cd backend && npx tsx tests/e2e/stripe-live.ts`, test-mode key only: it refuses anything else) that creates real checkout and portal sessions, a real test subscription, and replays the real events Stripe produced; **it has not been run yet** (no key). Reading the code against Stripe's documented behaviour already found and fixed three real mismatches (see docs/security). **Still untested against the real service:** completing a Google login, running the Stripe harness, and SMTP.
* **Remaining third parties are untested**: Stripe, SMTP, FCM. Their adapters are tested against fakes of the *contract*; a mistake in the contract itself would not be caught.
* **Load testing is limited** to the single-machine harness in [performance.md](performance.md): one API process, in-memory MongoDB, no network. A WebSocket load harness for rooms exists (`npm run perf:rooms`: 2,000 sockets, no lost updates, one instance, no Redis). A six-cycle repeat run (`CYCLES=6`) showed idle memory levelling off rather than climbing, but there is **no real soak test** (hours, heap snapshots), no multi-instance real-time load test, and no capacity planning. Security work is a developer review ([docs/security](../security/README.md)), **not** a penetration test, and `npm audit` is not yet a CI gate. Search and recommendation quality is tested for correctness on small fixtures, not for relevance on real listening data.
* **Accessibility:** the web app is audited with axe-core (WCAG 2.0/2.1 A and AA rules) on the main public and signed-in screens in light and dark themes (`frontend/web/e2e/a11y.spec.ts`), and it is clean. That audit found and fixed real problems (list/row semantics, link and button names that did not contain their visible text, genre tiles with insufficient text contrast). Automated rules catch only a fraction of issues: there has been **no screen-reader pass, no keyboard-only walkthrough, and the audits run on freshly created accounts, so screens are mostly in their empty states (populated tables, open dialogs and error states are not covered)**. The admin and artist studio screens get the same axe audit (`frontend/admin/e2e/a11y.spec.ts`) and are clean. On Flutter: labelled controls, tooltips and semantics on the widgets, and an unlabelled-button gate in the Flutter-web suite, but no screen-reader testing.
