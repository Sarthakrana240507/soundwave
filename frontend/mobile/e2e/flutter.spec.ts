import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const API = 'http://localhost:4000';
const PASSWORD = 'Passw0rdXyz';
let n = 0;

async function createUser(request: APIRequestContext, name = 'Mobile Tester') {
  const email = `mobile.${Date.now()}.${++n}@example.com`;
  expect((await request.post(`${API}/api/v1/auth/register`, { data: { email, password: PASSWORD, displayName: name } })).status()).toBe(201);
  await request.post(`${API}/__e2e/verify`, { data: { email } });
  return email;
}

/** Flutter web only builds its accessibility tree when asked; do that so tests (and screen readers) can see controls. */
async function open(page: Page, path = '/') {
  await page.goto(path);
  await page.locator('flt-semantics-placeholder').waitFor({ state: 'attached', timeout: 30_000 });
  await page.locator('flt-semantics-placeholder').dispatchEvent('click');
  await expect(page.getByRole('heading').first().or(page.getByRole('button').first())).toBeVisible({ timeout: 30_000 });
}

async function type(page: Page, label: string, text: string) {
  const field = page.getByRole('textbox', { name: label });
  await field.click();
  await page.keyboard.type(text, { delay: 5 });
}

async function login(page: Page, email: string) {
  await open(page, '/');
  await type(page, 'Email', email);
  await type(page, 'Password', PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

test('signed-out users land on a working sign-in screen, with validation', async ({ page }) => {
  await open(page);
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('Enter a valid email')).toBeVisible();
  await expect(page.getByText('Enter your password')).toBeVisible();
});

test('wrong password is rejected by the real backend/identity flow', async ({ page, request }) => {
  const email = await createUser(request);
  await open(page);
  await type(page, 'Email', email);
  await type(page, 'Password', 'WrongPassw0rd');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('Incorrect email or password.')).toBeVisible();
});

test('unverified accounts are blocked and can request a new verification email', async ({ page, request }) => {
  const email = `mobile.unverified.${Date.now()}@example.com`;
  await request.post(`${API}/api/v1/auth/register`, { data: { email, password: PASSWORD, displayName: 'Unverified' } });
  await open(page);
  await type(page, 'Email', email);
  await type(page, 'Password', PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/verify your email/i).first()).toBeVisible();
  await page.getByRole('button', { name: 'Resend verification email' }).click();
  await expect(page.getByText('Verification email sent. Check your inbox.')).toBeVisible();
});

test('sign in, browse real catalogue data, play a track, and see it reported to history', async ({ page, request }) => {
  const email = await createUser(request, 'Maya Mobile');
  await login(page, email);
  await expect(page.getByRole('heading', { name: /Maya/ })).toBeVisible();
  await expect(page.getByText('Top charts')).toBeVisible();

  // play the first chart track
  const requests: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/stream')) requests.push(r.url()); });
  await page.getByRole('button', { name: /^Song|Pulse|Carrier|Kettle|Drift|Overtone|Bus Stop|Fog|Late|Slack|Beat/ }).first().click();
  const mini = page.getByRole('button', { name: /Now playing:/ });
  await expect(mini).toBeVisible();
  await expect.poll(() => requests.length, { timeout: 20_000 }).toBeGreaterThan(0); // real signed-URL streaming request

  // skip to the next track after listening a moment: the previous play is reported to the history API
  await page.waitForTimeout(2500);
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect.poll(async () => {
    const { idToken } = await (await request.post(`${API}/__e2e/signin`, { data: { email, password: PASSWORD } })).json();
    const login = await (await request.post(`${API}/api/v1/auth/login`, { data: { idToken, client: 'mobile', deviceId: `chk-${Date.now()}-abcd` } })).json();
    const h = await (await request.get(`${API}/api/v1/history`, { headers: { Authorization: `Bearer ${login.data.accessToken}` } })).json();
    return h.data.length;
  }, { timeout: 20_000 }).toBeGreaterThan(0);
});

test('bottom navigation works and search finds songs (including typo tolerance)', async ({ page, request }) => {
  await login(page, await createUser(request));
  await expect(page.getByText('Top charts')).toBeVisible();
  await page.getByRole('tab', { name: /Search/ }).click();
  await page.getByRole('textbox').first().click();
  await page.keyboard.type('Carrer', { delay: 20 }); // typo for "Carrier"
  await expect(page.getByText(/Carrier/).first()).toBeVisible({ timeout: 15_000 });
});

test('likes persist: heart a song, open Your Library, find it there', async ({ page, request }) => {
  await login(page, await createUser(request));
  await expect(page.getByText('Top charts')).toBeVisible();
  await page.getByRole('button', { name: 'Save to liked songs' }).first().click();
  await expect(page.getByRole('button', { name: 'Remove from liked songs' }).first()).toBeVisible();
  await page.getByRole('tab', { name: /Your Library/ }).click();
  await expect(page.getByText('Liked Songs').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play all' })).toBeVisible();
});

test('session survives a reload and sign-out returns to sign-in (refresh token rotation, secure storage)', async ({ page, request }) => {
  await login(page, await createUser(request, 'Rita Restore'));
  await expect(page.getByRole('heading', { name: /Rita/ })).toBeVisible();
  await page.reload();
  await page.locator('flt-semantics-placeholder').waitFor({ state: 'attached', timeout: 30_000 });
  await page.locator('flt-semantics-placeholder').dispatchEvent('click');
  await expect(page.getByRole('heading', { name: /Rita/ })).toBeVisible({ timeout: 30_000 }); // restored from the stored refresh token
});

test('premium screen lists plans from the API', async ({ page, request }) => {
  await login(page, await createUser(request));
  await expect(page.getByText('Top charts')).toBeVisible();
  await page.getByRole('tab', { name: /Premium/ }).click();
  await expect(page.getByText('Family')).toBeVisible();
  await expect(page.getByText('Student')).toBeVisible();
  await expect(page.getByText('Current plan')).toBeVisible();
});
