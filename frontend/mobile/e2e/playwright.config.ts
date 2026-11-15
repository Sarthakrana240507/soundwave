import { defineConfig, devices } from '@playwright/test';

/**
 * Drives the Flutter *web* build (built with --dart-define=SW_E2E=true) against the real backend harness.
 * Flutter paints to a canvas, so tests use its accessibility (semantics) tree — which doubles as an a11y check.
 * Build first:  flutter build web --release --dart-define=SW_E2E=true --dart-define=API_BASE_URL=http://localhost:4000
 */
export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  timeout: 60_000,
  expect: { timeout: 12_000 },
  workers: 1,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:5180', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 420, height: 860 } } }],
  webServer: [
    { command: 'npx tsx tests/e2e/server.ts', cwd: '../../../backend', url: 'http://localhost:4000/api/v1/health/live', reuseExistingServer: false, timeout: 120_000 },
    { command: 'python3 -m http.server 5180 --directory ../build/web', url: 'http://localhost:5180', reuseExistingServer: false, timeout: 30_000 },
  ],
});
