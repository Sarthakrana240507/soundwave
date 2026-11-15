# Flutter web smoke tests (work in progress, NOT passing)

Drives the Flutter **web** build against the real backend harness through Flutter's accessibility (semantics) tree.
The E2E build turns semantics on at startup (`main.dart`, behind the compile-time `SW_E2E` flag), so controls are real
DOM nodes: text fields are `<input aria-label>`, buttons `role=button`, tabs `role=tab`, headings `role=heading`.

## Status

Last runs: **1-2 of 12 tests pass**; the rest fail. What has been established:

- The app itself works in a real browser: it loads, routes signed-out users to sign-in, validates, and (in a manual
  diagnostic run) signed in against the real backend and rendered a personalised home with real catalogue data.
- Fixed so far: Flutter web needed semantics enabled up front; the harness `/__e2e/*` routes needed CORS (the app is on
  another origin than the API); Flutter mirrors messages into an `aria-live` region, so text queries must tolerate duplicates.
- **Open problem:** entering text. `Locator.fill()` into the *first* field is sometimes dropped (screenshots show the
  Email field empty while Password is filled). Click-then-`keyboard.type` with strict focus/value assertions did not fix it.
  Ideas not yet tried: wait for the field's text-editing overlay (`flt-text-editing`/`textarea`) before typing; type via
  `page.keyboard` without asserting the semantics node's value; or switch to Flutter's own `integration_test` driven by
  chromedriver.

## Run

```bash
cd frontend/mobile
flutter build web --release --dart-define=SW_E2E=true --dart-define=API_BASE_URL=http://localhost:4000
cd e2e && npm install && npx playwright test
```
