import { expect, type APIRequestContext, type Page } from '@playwright/test';

export const PASSWORD = 'Passw0rdXyz';
let n = 0;
export const uniqueEmail = (tag = 'user') => `${tag}.${Date.now()}.${++n}@example.com`;

/** Create + verify an account through the real API (fast path for tests that aren't about signing up). */
export async function createVerifiedUser(request: APIRequestContext, opts: { email?: string; name?: string; plan?: string } = {}) {
  const email = opts.email ?? uniqueEmail();
  const r = await request.post('/api/v1/auth/register', { data: { email, password: PASSWORD, displayName: opts.name ?? 'Test User' } });
  expect(r.status()).toBe(201);
  await request.post('/__e2e/verify', { data: { email } });
  if (opts.plan) await request.post('/__e2e/plan', { data: { email, plan: opts.plan } });
  return email;
}

export async function loginViaUi(page: Page, email: string, remember = true) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  if (!remember) await page.getByLabel('Remember me').uncheck();
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/Good (morning|afternoon|evening)|Still up/);
}

export const audioTime = (page: Page) => page.evaluate(() => (window as unknown as { __audio: HTMLAudioElement }).__audio?.currentTime ?? -1);
