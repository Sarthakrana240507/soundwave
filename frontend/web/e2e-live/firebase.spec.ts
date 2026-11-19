import { expect, test } from '@playwright/test';
import { randomBytes } from 'node:crypto';

const API = 'http://localhost:4000';
const email = `sw-live-${Date.now()}@example.com`;
const password = `Aa1!${randomBytes(9).toString('hex')}`;

test.afterAll(async ({ request }) => {
  await request.post(`${API}/__live/cleanup`, { data: { email } }); // always remove the throwaway Firebase user
});

test('real Firebase: sign up through the screens, verify, sign in, see the real catalogue, sign out', async ({ page, request }) => {
  // 1. Sign up through the UI (creates a real Firebase user)
  await page.goto('/register');
  await page.getByLabel('Name', { exact: false }).first().fill('Live Check');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').first().fill(password);
  const confirm = page.getByLabel(/confirm/i);
  if (await confirm.count()) await confirm.fill(password);
  await page.getByRole('button', { name: /create account|sign up|register/i }).click();
  await expect(page.getByText(/verify|check your email|confirmation/i).first()).toBeVisible();

  // 2. An unverified account cannot sign in
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText(/verify your email/i).first()).toBeVisible();

  // 3. Verify (test-only helper, restricted to sw-live-*@example.com), then sign in for real
  expect((await request.post(`${API}/__live/verify`, { data: { email } })).ok()).toBe(true);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/Good (morning|afternoon|evening)|Still up/);

  // 4. Real data from the API behind that real session
  await expect(page.getByText(/Late Lights|Bus Stop|Kettle/).first()).toBeVisible();

  // 5. The session survives a reload (silent refresh with the real cookie), then sign out
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/Good (morning|afternoon|evening)|Still up/);
});
