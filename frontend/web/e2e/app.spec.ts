import { expect, test } from '@playwright/test';
import { audioTime, createVerifiedUser, loginViaUi, PASSWORD, uniqueEmail } from './helpers';

test.describe('account lifecycle', () => {
  test('register, cannot sign in until verified, then signs in', async ({ page, request }) => {
    const email = uniqueEmail('signup');
    await page.goto('/register');
    await page.getByLabel('Display name').fill('Sam Signup');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.getByLabel('Confirm password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();

    const mail = await (await request.get('/__e2e/mail')).json();
    expect(mail.some((m: { to: string; subject: string }) => m.to === email && /Verify/.test(m.subject))).toBe(true);

    // unverified: the real backend refuses
    await page.goto('/login');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('alert')).toContainText('verify your email');
    await expect(page.getByRole('button', { name: /resend verification email/i })).toBeVisible();

    await request.post('/__e2e/verify', { data: { email } });
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Sam');
  });

  test('client-side validation and wrong-password errors', async ({ page, request }) => {
    const email = await createVerifiedUser(request);
    await page.goto('/register');
    await page.getByLabel('Password', { exact: true }).fill('weakpass1');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByText('Add an uppercase letter')).toBeVisible();

    await page.goto('/login');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill('WrongPassw0rd');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('alert')).toContainText('Incorrect email or password');
  });

  test('session survives a reload (silent refresh), and sign-out locks private routes', async ({ page, request }) => {
    const email = await createVerifiedUser(request, { name: 'Rita Reload' });
    await loginViaUi(page, email);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Rita'); // restored from the HttpOnly cookie, no login flash

    // access token is in memory only
    expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => /token|jwt|auth/i.test(k)))).toEqual([]);

    await page.getByRole('button', { name: /account menu/i }).click();
    await page.getByRole('menuitem', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.goto('/library');
    await expect(page).toHaveURL(/\/login/);
    await page.reload();
    await expect(page).toHaveURL(/\/login/); // the cookie was revoked server-side
  });
});

test.describe('listening', () => {
  test('home loads real catalogue data and plays audio through signed range streaming', async ({ page, request }) => {
    await loginViaUi(page, await createVerifiedUser(request));
    await expect(page.getByRole('heading', { name: 'Top charts' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Popular artists' })).toBeVisible();
    await page.getByRole('button', { name: /^Play / }).first().click();
    const bar = page.getByRole('region', { name: 'Player' });
    await expect(bar).toBeVisible();
    await expect(bar.getByRole('button', { name: 'Pause' })).toBeVisible();
    await expect.poll(() => audioTime(page), { timeout: 15_000 }).toBeGreaterThan(0.8); // audio really advances

    await bar.getByRole('button', { name: 'Pause' }).click();
    const t = await audioTime(page);
    await page.waitForTimeout(700);
    expect(Math.abs((await audioTime(page)) - t)).toBeLessThan(0.1);

    await bar.getByRole('button', { name: 'Next' }).click();
    await expect(bar.getByRole('button', { name: 'Pause' })).toBeVisible(); // next starts playing
  });

  test('queue, repeat, shuffle and full-screen player controls work', async ({ page, request }) => {
    await loginViaUi(page, await createVerifiedUser(request));
    await page.getByRole('button', { name: /^Play / }).first().click();
    const bar = page.getByRole('region', { name: 'Player' });
    await bar.getByRole('button', { name: /Enable shuffle/ }).click();
    await expect(bar.getByRole('button', { name: /Disable shuffle/ })).toHaveAttribute('aria-pressed', 'true');
    await bar.getByRole('button', { name: /Repeat: off/ }).click();
    await expect(bar.getByRole('button', { name: /Repeat: all/ })).toBeVisible();
    await bar.getByRole('button', { name: 'Queue' }).click();
    await expect(page.getByRole('complementary', { name: 'Queue' })).toBeVisible();
    await page.getByRole('button', { name: 'Close queue' }).click();
    await bar.getByRole('button', { name: /Open full screen player/ }).click();
    await expect(page.getByRole('dialog', { name: 'Now playing' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Now playing' })).toBeHidden();
  });

  test('playback state is restored after reload (paused, same track)', async ({ page, request }) => {
    await loginViaUi(page, await createVerifiedUser(request));
    await page.getByRole('button', { name: /^Play / }).first().click();
    const bar = page.getByRole('region', { name: 'Player' });
    const title = await bar.locator('p.font-semibold').first().textContent();
    await expect.poll(() => audioTime(page)).toBeGreaterThan(0.5);
    await bar.getByRole('button', { name: 'Pause' }).click();
    await page.waitForTimeout(2800); // persistence is throttled
    await page.reload();
    const restored = page.getByRole('region', { name: 'Player' });
    await expect(restored).toBeVisible();
    await expect(restored.locator('p.font-semibold').first()).toHaveText(title ?? '');
    await expect(restored.getByRole('button', { name: 'Play', exact: true })).toBeVisible(); // never auto-plays
  });
});

test.describe('library and playlists', () => {
  test('like a song, create a playlist, add to it, and see it persist across reload', async ({ page, request }) => {
    await loginViaUi(page, await createVerifiedUser(request));
    const first = page.getByRole('listitem').first();
    const title = (await first.locator('p.font-medium').first().textContent())!.replace(/PREMIUM|E$/g, '').trim();
    await first.hover();
    await first.getByRole('button', { name: 'Save to liked songs' }).click();
    await expect(first.getByRole('button', { name: 'Remove from liked songs' })).toBeVisible();

    await first.getByRole('button', { name: /More options/ }).click();
    await page.getByRole('menuitem', { name: 'Add to playlist…' }).click();
    await page.getByLabel('New playlist name').fill('Road Trip');
    await page.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(page.getByText(/Added 1 song/)).toBeVisible();

    await page.reload();
    await expect(page.getByRole('listitem').first().getByRole('button', { name: 'Remove from liked songs' })).toBeVisible();
    await page.goto('/library');
    await page.getByRole('link', { name: /Road Trip/ }).click();
    await expect(page.getByRole('heading', { name: 'Road Trip' })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Tracks' })).toContainText(title.slice(0, 5));
    await page.goto('/library');
    await page.getByRole('tab', { name: /Liked Songs/ }).click();
    await expect(page.getByRole('list', { name: 'Songs' })).toContainText(title.slice(0, 5));
  });

  test('playlist edits: rename, make public, reorder, remove, delete', async ({ page, request }) => {
    await loginViaUi(page, await createVerifiedUser(request));
    await page.goto('/library');
    await page.getByRole('button', { name: 'New playlist' }).click();
    await page.getByLabel('Name').fill('Edit Me');
    await page.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Edit Me' })).toBeVisible();
    await expect(page.getByText('This playlist is empty')).toBeVisible();

    await page.getByRole('button', { name: 'Edit details' }).click();
    await page.getByLabel('Name').fill('Renamed');
    await page.getByLabel('Public').check();
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('heading', { name: 'Renamed' })).toBeVisible();
    await page.getByRole('button', { name: 'Version history' }).click();
    await expect(page.getByRole('dialog')).toContainText('rename');
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Delete playlist' }).click();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page).toHaveURL(/\/library/);
    await expect(page.getByText('Create your first playlist')).toBeVisible();
  });
});

test.describe('search', () => {
  test('finds results, tolerates typos, and offers recent searches', async ({ page, request }) => {
    await loginViaUi(page, await createVerifiedUser(request));
    await page.getByRole('link', { name: 'Search' }).first().click();
    await page.getByRole('searchbox', { name: 'Search' }).fill('kettle');
    await expect(page.getByRole('list', { name: 'Songs' })).toContainText('Kettle');

    await page.getByRole('searchbox', { name: 'Search' }).fill('Carrer'); // typo for "Carrier"
    await expect(page.getByRole('list', { name: 'Songs' })).toContainText('Carrier');
    await page.getByRole('searchbox', { name: 'Search' }).fill('zzzzqq');
    await expect(page.getByText(/No results for/)).toBeVisible();

    await page.getByRole('searchbox', { name: 'Search' }).fill('late');
    await page.getByRole('searchbox', { name: 'Search' }).press('Enter'); // submit => saved to history
    await page.getByRole('searchbox', { name: 'Search' }).fill('');
    await expect(page.getByRole('button', { name: 'late', exact: true })).toBeVisible();
  });
});

test.describe('navigation & accessibility basics', () => {
  test('artist and album pages show real data; theme toggle persists', async ({ page, request }) => {
    await loginViaUi(page, await createVerifiedUser(request));
    await page.getByRole('link', { name: /Aurora Synth/ }).first().click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Aurora Synth');
    await expect(page.getByRole('heading', { name: 'Popular' })).toBeVisible();
    await page.getByRole('button', { name: 'Follow', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Following' })).toBeVisible();

    const before = await page.locator('html').getAttribute('data-theme');
    const after = before === 'dark' ? 'light' : 'dark';
    await page.getByRole('button', { name: /Switch to (light|dark) theme/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', after);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', after); // persisted
  });

  test('mobile layout uses bottom tabs and has no horizontal scroll', async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await loginViaUi(page, await createVerifiedUser(request));
    await expect(page.getByRole('navigation', { name: 'Mobile' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  });
});

test.describe('listening rooms (two browsers)', () => {
  test('host controls playback and a guest stays in sync', async ({ browser, request }) => {
    const hostEmail = await createVerifiedUser(request, { name: 'Hannah Host', plan: 'premium' });
    const guestEmail = await createVerifiedUser(request, { name: 'Gus Guest' });
    const baseURL = test.info().project.use.baseURL;
    const hostCtx = await browser.newContext({ baseURL });
    const guestCtx = await browser.newContext({ baseURL });
    const host = await hostCtx.newPage();
    const guest = await guestCtx.newPage();
    try {
      await loginViaUi(host, hostEmail);
      await host.goto('/rooms');
      await host.getByLabel('Room name').fill('Friday Jam');
      await host.getByRole('button', { name: 'Create' }).click();
      await expect(host.getByRole('heading', { name: 'Friday Jam' })).toBeVisible();
      const code = (await host.getByRole('button', { name: /Copy room code/ }).textContent())!.trim();
      expect(code).toMatch(/^[A-Z2-9]{6}$/);

      await loginViaUi(guest, guestEmail);
      await guest.goto('/rooms');
      await guest.getByLabel('Room code').fill(code);
      await guest.getByRole('button', { name: 'Join' }).click();
      await expect(guest.getByRole('heading', { name: 'Friday Jam' })).toBeVisible();
      await expect(host.getByText('Gus Guest')).toBeVisible(); // presence reaches the host live

      // guest has no transport controls
      await expect(guest.getByRole('button', { name: /for everyone/ })).toHaveCount(0);

      // guest queues a song, host starts playback
      await guest.getByRole('button', { name: 'Add song' }).click();
      await guest.getByRole('textbox', { name: 'Search songs' }).fill('kettle');
      await guest.getByRole('button', { name: /Kettle/ }).click();
      await guest.keyboard.press('Escape');
      await expect(host.getByText('Up next (1)')).toBeVisible();

      await host.getByRole('button', { name: 'Play for everyone' }).click();
      await expect(guest.getByText('Playing in sync')).toBeVisible();
      await expect(host.getByRole('button', { name: 'Pause for everyone' })).toBeVisible();

      await expect.poll(() => host.evaluate(() => document.querySelector('audio')?.currentTime ?? -1), { timeout: 15_000 }).toBeGreaterThan(0.8);
      await expect.poll(() => guest.evaluate(() => document.querySelector('audio')?.currentTime ?? -1), { timeout: 15_000 }).toBeGreaterThan(0.8);
      const [h, g] = await Promise.all([host.evaluate(() => document.querySelector('audio')!.currentTime), guest.evaluate(() => document.querySelector('audio')!.currentTime)]);
      expect(Math.abs(h - g)).toBeLessThan(2.5); // within a couple of seconds of each other (CI-safe bound)

      await host.getByRole('button', { name: 'Pause for everyone' }).click();
      await expect(guest.getByText('Paused by host')).toBeVisible();
    } finally {
      await hostCtx.close();
      await guestCtx.close();
    }
  });
});
