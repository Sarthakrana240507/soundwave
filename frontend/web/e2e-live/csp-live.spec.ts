import { expect, test } from '@playwright/test';
import { randomBytes } from 'node:crypto';

const API = 'http://localhost:4000';
const email = `sw-live-${Date.now()}@example.com`;
const password = `Aa1!${randomBytes(9).toString('hex')}`;

test.afterAll(async ({ request }) => {
  await request.post(`${API}/__live/cleanup`, { data: { email } }); // always remove the throwaway Firebase user
});

test('real Firebase under the shipped CSP: sign up, sign in, browse; nothing the app needs is blocked', async ({ page, request }) => {
  await page.addInitScript(() => {
    (window as unknown as { __csp: string[] }).__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => (window as unknown as { __csp: string[] }).__csp.push(`${e.violatedDirective} blocked ${e.blockedURI || 'inline'}`));
  });
  const blocked: string[] = [];
  page.on('console', (m) => { if (/Content Security Policy|Refused to/i.test(m.text())) blocked.push(m.text()); });

  await page.goto('/register');
  await page.getByLabel('Name', { exact: false }).first().fill('Live Check');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').first().fill(password);
  const confirm = page.getByLabel(/confirm/i);
  if (await confirm.count()) await confirm.fill(password);
  await page.getByRole('button', { name: /create account|sign up|register/i }).click();
  await expect(page.getByText(/verify|check your email|confirmation/i).first()).toBeVisible();

  expect((await request.post(`${API}/__live/verify`, { data: { email } })).ok()).toBe(true);
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/Good (morning|afternoon|evening)|Still up/);
  await expect(page.getByText(/Late Lights|Bus Stop|Kettle/).first()).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/Good (morning|afternoon|evening)|Still up/);

  expect(await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp)).toEqual([]);
  expect(blocked).toEqual([]);
});
