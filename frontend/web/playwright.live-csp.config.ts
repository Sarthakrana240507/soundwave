import { defineConfig, devices } from '@playwright/test';

/**
 * REAL Firebase through the PRODUCTION build under the shipped Content-Security-Policy: proves the policy lets the Firebase Auth
 * endpoints through. Needs backend/.env and frontend/web/.env (your own project; one throwaway sw-live-*@example.com user is created
 * and removed). Run: npx playwright test -c playwright.live-csp.config.ts. Manual: it needs your credentials, so it is not in CI.
 */
export default defineConfig({
  testDir: './e2e-live',
  testMatch: 'csp-live.spec.ts',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:4173', screenshot: 'only-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    { command: 'npx tsx tests/e2e/live-server.ts', cwd: '../../backend', env: { API_BASE_URL: 'http://localhost:4173' }, url: 'http://localhost:4000/api/v1/health/live', reuseExistingServer: false, timeout: 120_000 },
    // No VITE_E2E: the real Firebase SDK, configured from frontend/web/.env
    { command: 'npx vite build --outDir dist-csp --emptyOutDir && npx vite preview -c vite.csp.config.ts --outDir dist-csp', env: { VITE_API_URL: 'http://localhost:4173' }, url: 'http://localhost:4173', reuseExistingServer: false, timeout: 180_000 },
  ],
});
