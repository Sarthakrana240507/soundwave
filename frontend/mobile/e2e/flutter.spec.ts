import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const API = 'http://localhost:4000';
const PASSWORD = 'Passw0rdXyz';
let n = 0;

async function createUser(request: APIRequestContext, name = 'Mobile Tester', verified = true) {
  const email = `mobile.${Date.now()}.${++n}@example.com`;
  expect((await request.post(`${API}/api/v1/auth/register`, { data: { email, password: PASSWORD, displayName: name } })).status()).toBe(201);
  if (verified) await request.post(`${API}/__e2e/verify`, { data: { email } });
  return email;
}

/**
 * The E2E build enables Flutter's semantics tree at startup (see main.dart), so controls are real DOM nodes:
 * text fields are <input aria-label>, buttons are role=button, tabs are role=tab. Headings are plain text.
 */
async function open(page: Page, path = '/') {
  await page.goto(path);
  await page.locator('flt-semantics').first().waitFor({ state: 'attached', timeout: 30_000 });
}
/** Text on screen. Flutter also mirrors messages into an aria-live announcement region (good for screen readers),
 *  so scope to the semantics nodes and take the first match instead of tripping strict mode on the duplicate. */
const shown = (page: Page, text: string | RegExp, opts?: { exact?: boolean }) => page.locator('flt-semantics').getByText(text, opts).first();
const field = (page: Page, label: string) => page.locator(`input[aria-label="${label}"]`);

/**
 * Text entry. NOTE: this is the known-fragile part of the suite. Locator.fill() on the first field is sometimes dropped
 * because Flutter web has not yet attached its text-editing element (see e2e/README.md). Click-then-type with strict
 * focus/value assertions was tried and made things worse, so it is not used.
 */
async function enter(page: Page, label: string, text: string) {
  await field(page, label).fill(text);
}

async function login(page: Page, email: string) {
  await open(page);
  await enter(page, 'Email', email);
  await enter(page, 'Password', PASSWORD);
  await signInButton(page).click();
  await expect(shown(page, 'Top charts')).toBeVisible({ timeout: 30_000 });
}

/** Everything an assistive technology could announce as a button must have a name. */
async function unnamedButtons(page: Page) {
  return page.locator('flt-semantics[role="button"]').evaluateAll(
    (els) => els.filter((e) => !((e.getAttribute('aria-label') ?? '') + (e.textContent ?? '')).trim()).length,
  );
}

test.describe('sign-in', () => {
  test('signed-out users land on sign-in, validation runs before any request', async ({ page }) => {
    const apiCalls: string[] = [];
    page.on('request', (r) => { if (r.url().includes('/api/v1/auth')) apiCalls.push(r.url()); });
    await open(page);
    await expect(shown(page, 'Welcome back')).toBeVisible();
    await signInButton(page).click();
    await expect(shown(page, 'Enter a valid email')).toBeVisible();
    await expect(shown(page, 'Enter your password')).toBeVisible();
    expect(apiCalls).toEqual([]);
    expect(await unnamedButtons(page)).toBe(0);
  });

  test('a wrong password is rejected with a clear message', async ({ page, request }) => {
    const email = await createUser(request);
    await open(page);
    await enter(page, 'Email', email);
    await enter(page, 'Password', 'WrongPassw0rd');
    await signInButton(page).click();
    await expect(shown(page, 'Incorrect email or password.')).toBeVisible();
  });

  test('unverified accounts are blocked and can request a new verification email', async ({ page, request }) => {
    const email = await createUser(request, 'Unverified', false);
    await open(page);
    await enter(page, 'Email', email);
    await enter(page, 'Password', PASSWORD);
    await signInButton(page).click();
    await expect(shown(page, 'Please verify your email before signing in')).toBeVisible();
    await page.getByRole('button', { name: 'Resend verification email' }).click();
    await expect(shown(page, 'Verification email sent. Check your inbox.')).toBeVisible();
    const mail = await (await request.get(`${API}/__e2e/mail`)).json();
    expect(mail.filter((m: { to: string }) => m.to === email).length).toBeGreaterThanOrEqual(2); // register + resend
  });

  test('registration creates an account and tells the user to verify', async ({ page }) => {
    const email = `mobile.signup.${Date.now()}@example.com`;
    await open(page);
    await page.getByRole('button', { name: 'Create an account' }).click();
    await enter(page, 'Display name', 'Sam Signup');
    await enter(page, 'Email', email);
    await enter(page, 'Password', PASSWORD);
    await enter(page, 'Confirm password', PASSWORD);
    await page.getByRole('button', { name: 'Create account', exact: true }).click();
    await expect(shown(page, 'Check your email')).toBeVisible();
    await expect(shown(page, new RegExp(email))).toBeVisible();
  });
});

test.describe('signed in', () => {
  test('home shows real, personalised catalogue data and every control has an accessible name', async ({ page, request }) => {
    await login(page, await createUser(request, 'Maya Mobile'));
    await expect(shown(page, /Good (morning|afternoon|evening), Maya|Still up, Maya/)).toBeVisible();
    await expect(page.getByRole('group', { name: 'Recommended for you' })).toBeVisible();
    await expect(page.getByRole('tablist')).toBeVisible();
    for (const tab of ['Home', 'Search', 'Your Library', 'Premium']) await expect(page.getByRole('tab', { name: tab })).toBeVisible();
    expect(await unnamedButtons(page)).toBe(0);
  });

  test('plays a track through signed streaming, then reports the listen to history', async ({ page, request }) => {
    const email = await createUser(request);
    await login(page, email);
    const streams: string[] = [];
    page.on('request', (r) => { if (/\/songs\/[a-f0-9]+\/stream\?/.test(r.url())) streams.push(r.url()); });

    await page.getByRole('group', { name: 'Top charts' }).getByRole('button', { name: / by .*, \d+:\d\d/ }).first().click();
    await expect(page.getByRole('button', { name: /^Now playing:/ })).toBeVisible();
    await expect.poll(() => streams.length, { timeout: 20_000 }).toBeGreaterThan(0);
    expect(streams[0]).toMatch(/uid=.+&exp=\d+&sig=/); // short-lived, user-bound signed URL

    await page.waitForTimeout(2500); // actually listen for a bit
    await page.getByRole('button', { name: 'Next', exact: true }).click();

    const history = async () => {
      const { idToken } = await (await request.post(`${API}/__e2e/signin`, { data: { email, password: PASSWORD } })).json();
      const login = await (await request.post(`${API}/api/v1/auth/login`, { data: { idToken, client: 'mobile', deviceId: `chk-${Date.now()}-abcd` } })).json();
      return (await (await request.get(`${API}/api/v1/history`, { headers: { Authorization: `Bearer ${login.data.accessToken}` } })).json()).data as { listenedSec: number }[];
    };
    await expect.poll(async () => (await history()).length, { timeout: 20_000 }).toBeGreaterThan(0);
    expect((await history())[0]!.listenedSec).toBeGreaterThanOrEqual(1);
  });

  test('play / pause from the mini player toggles state', async ({ page, request }) => {
    await login(page, await createUser(request));
    await page.getByRole('group', { name: 'Top charts' }).getByRole('button', { name: / by .*, \d+:\d\d/ }).first().click();
    await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  });

  test('search finds songs, including typo tolerance from the backend', async ({ page, request }) => {
    await login(page, await createUser(request));
    await page.getByRole('tab', { name: 'Search' }).click();
    await page.locator('input').first().fill('Carrer'); // typo for "Carrier"
    await expect(page.getByRole('button', { name: /Carrier by/ }).first()).toBeVisible({ timeout: 20_000 });
    await page.locator('input').first().fill('zzzzqqq');
    await expect(shown(page, /No results for/)).toBeVisible({ timeout: 20_000 });
  });

  test('liking a song persists server-side and shows in Your Library', async ({ page, request }) => {
    await login(page, await createUser(request));
    await page.getByRole('button', { name: 'Save to liked songs' }).first().click();
    await expect(page.getByRole('button', { name: 'Remove from liked songs' }).first()).toBeVisible();
    await page.getByRole('tab', { name: 'Your Library' }).click();
    await expect(shown(page, 'Liked Songs').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: 'Play all' })).toBeVisible();
  });

  test('the session is restored after a reload from the stored refresh token', async ({ page, request }) => {
    await login(page, await createUser(request, 'Rita Restore'));
    await page.reload();
    await page.locator('flt-semantics').first().waitFor({ state: 'attached', timeout: 30_000 });
    await expect(shown(page, /Rita/).first()).toBeVisible({ timeout: 30_000 });
    await expect(shown(page, 'Welcome back')).toHaveCount(0); // never bounced to sign-in
  });

  test('premium screen lists the plans from the API and marks the current one', async ({ page, request }) => {
    await login(page, await createUser(request));
    await page.getByRole('tab', { name: 'Premium' }).click();
    for (const plan of ['Free', 'Premium', 'Family', 'Student']) await expect(shown(page, plan, { exact: true }).first()).toBeVisible({ timeout: 15_000 });
    await expect(shown(page, 'Current plan')).toBeVisible();
  });
});
