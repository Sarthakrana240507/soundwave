# Flutter web smoke tests (work in progress)

Drives the Flutter **web** build against the real backend harness through Flutter's accessibility (semantics) tree.

**Status: NOT passing yet.** All 8 tests currently fail at the first step: the helper that switches on Flutter's
accessibility tree (`flt-semantics-placeholder`) does not produce queryable roles. The app itself loads and renders the
sign-in screen correctly in Chromium (see a failing test's screenshot), so this is a test-harness problem, not an app crash.

```bash
cd frontend/mobile
flutter build web --release --dart-define=SW_E2E=true --dart-define=API_BASE_URL=http://localhost:4000
cd e2e && npm install && npx playwright test
```
