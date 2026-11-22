import { defineConfig, devices } from '@playwright/test';

/** Browser test against REAL Firebase. Run: npx playwright test -c playwright.live.config.ts (needs backend/.env and frontend/web/.env). */
export default defineConfig({
  testDir: './e2e-live',
  testIgnore: 'csp-live.spec.ts', // that one runs under playwright.live-csp.config.ts
  timeout: 60_000,
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:5173', screenshot: 'only-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    { command: 'npx tsx tests/e2e/live-server.ts', cwd: '../../backend', url: 'http://localhost:4000/api/v1/health/live', reuseExistingServer: false, timeout: 120_000 },
    // No VITE_E2E: the app uses the real Firebase SDK with the config in frontend/web/.env
    { command: 'npm run dev -- --strictPort', url: 'http://localhost:5173', reuseExistingServer: false, timeout: 60_000 },
  ],
});
