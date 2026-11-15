import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 45_000,
  expect: { timeout: 8_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:5174', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    { command: 'npx tsx tests/e2e/server.ts', cwd: '../../backend', url: 'http://localhost:4000/api/v1/health/live', reuseExistingServer: false, timeout: 120_000 },
    { command: 'npm run dev -- --strictPort', env: { VITE_E2E: 'true' }, url: 'http://localhost:5174', reuseExistingServer: false, timeout: 60_000 },
  ],
});
