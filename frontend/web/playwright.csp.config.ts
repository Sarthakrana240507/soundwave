import { defineConfig, devices } from '@playwright/test';

/**
 * The browser suite against the PRODUCTION build served under the shipped Content-Security-Policy (see vite.csp.config.ts).
 * Run: npm run e2e:csp. A policy that blocks something the app needs shows up as a failing functional test or a recorded violation.
 */
export default defineConfig({
  testDir: '.',
  testMatch: ['e2e/app.spec.ts', 'e2e-csp/*.spec.ts'],
  timeout: 45_000,
  expect: { timeout: 8_000 },
  workers: 1,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:4173', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] } } }],
  webServer: [
    { command: 'npx tsx tests/e2e/server.ts', cwd: '../../backend', env: { API_BASE_URL: 'http://localhost:4173' }, url: 'http://localhost:4000/api/v1/health/live', reuseExistingServer: false, timeout: 120_000 },
    {
      command: 'npx vite build --outDir dist-csp --emptyOutDir && npx vite preview -c vite.csp.config.ts --outDir dist-csp',
      env: { VITE_E2E: 'true' },
      url: 'http://localhost:4173',
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
});
