import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 45_000,
  expect: { timeout: 8_000 },
  fullyParallel: false,
  workers: 1, // tests share one in-memory backend
  retries: 0,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:5173', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] } } }],
  webServer: [
    {
      // the real backend (Express + Socket.IO + Mongo) with an in-memory DB and a fake identity provider
      command: 'npx tsx tests/e2e/server.ts',
      cwd: '../../backend',
      env: { PAYMENT_DEMO: 'true' }, // the practice payment provider, so the purchase flow is testable end to end
      url: 'http://localhost:4000/api/v1/health/live',
      reuseExistingServer: false,
      timeout: 120_000,
    },
    { command: 'npm run dev -- --strictPort', env: { VITE_E2E: 'true' }, url: 'http://localhost:5173', reuseExistingServer: false, timeout: 60_000 },
  ],
});
