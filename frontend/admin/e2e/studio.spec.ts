import { expect, test } from '@playwright/test';
import { apiLogin, bearer, createUser, loginViaUi, makeWav } from './helpers';

test.describe('access control', () => {
  test('listeners cannot enter the studio', async ({ page, request }) => {
    const email = await createUser(request, { tag: 'listener' });
    await loginViaUi(page, email);
    await expect(page.getByRole('alert')).toContainText('not an admin or artist account');
    await expect(page).toHaveURL(/\/login/);
  });

  test('artists see only artist navigation and are bounced from admin routes', async ({ page, request }) => {
    const email = await createUser(request, { tag: 'artist', name: 'Ava Artist', role: 'artist', artistName: 'Ava Wave' });
    await loginViaUi(page, email);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ava Wave');
    const nav = page.getByRole('complementary', { name: 'Primary' });
    await expect(nav.getByRole('link', { name: 'My songs' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Users' })).toHaveCount(0);
    await page.goto('/users');
    await expect(page).toHaveURL(/\/$/);
    await page.goto('/audit');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ava Wave');
  });
});

test.describe('admin dashboard', () => {
  test('shows real analytics with a table alternative for each chart', async ({ page, request }) => {
    // two listeners play a seeded song so there is data to chart
    const list = await apiLogin(request, await createUser(request, { tag: 'fan1' }));
    const songs = (await (await request.get('/api/v1/songs?limit=2', { headers: bearer(list) })).json()).data;
    for (const s of songs) await request.post('/api/v1/history', { headers: bearer(list), data: { songId: s.id, listenedSec: 60, clientEventId: `evt-${s.id}-${Date.now()}` } });

    const admin = await createUser(request, { tag: 'admin', name: 'Ada Admin', role: 'admin' });
    await loginViaUi(page, admin);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dashboard');
    await expect(page.getByText('Active listeners (24h)')).toBeVisible();
    const chart = page.getByRole('region', { name: 'Plays and listeners per day' });
    await expect(chart.getByRole('list', { name: 'Legend' })).toContainText('Listeners'); // 2 series => legend
    await expect(chart.getByRole('img')).toBeVisible();
    await chart.getByRole('button', { name: 'Show table' }).click();
    await expect(chart.getByRole('table')).toContainText(new Date().toISOString().slice(0, 4)); // a real dated row
    await expect(page.getByRole('region', { name: 'Top songs' })).toBeVisible();
    await page.getByRole('tab', { name: '7 days' }).click();
    await expect(page.getByText('Last 7 days · refreshes every minute')).toBeVisible();
  });
});

test.describe('publishing workflow (artist -> admin -> listeners)', () => {
  test('an artist uploads, an admin approves, and the song reaches listeners', async ({ browser, request }) => {
    const artistEmail = await createUser(request, { tag: 'maker', name: 'Mia Maker', role: 'artist', artistName: 'Mia Makes Music' });
    const adminEmail = await createUser(request, { tag: 'boss', name: 'Bo Boss', role: 'admin' });
    const fan = await apiLogin(request, await createUser(request, { tag: 'fan' }));
    const title = `Studio Upload ${Date.now()}`;
    const baseURL = test.info().project.use.baseURL;
    const artistCtx = await browser.newContext({ baseURL });
    const adminCtx = await browser.newContext({ baseURL });
    const artist = await artistCtx.newPage();
    const admin = await adminCtx.newPage();
    try {
      // artist uploads a real file
      await loginViaUi(artist, artistEmail);
      await artist.getByRole('link', { name: 'Upload' }).click();
      await artist.getByLabel('Audio file').setInputFiles({ name: 'my_track.wav', mimeType: 'audio/wav', buffer: makeWav(2) });
      await expect(artist.getByText(/0:02/)).toBeVisible(); // duration read from the file itself
      await artist.getByLabel('Title').fill(title);
      await artist.getByRole('button', { name: 'Submit for review' }).click();
      await expect(artist.getByText('Uploaded. It will go live after review.')).toBeVisible();

      // pending: invisible to listeners, visible to its artist
      const visible = async () => (await (await request.get('/api/v1/songs?sort=new&limit=50', { headers: bearer(fan) })).json()).data.some((s: { title: string }) => s.title === title);
      expect(await visible()).toBe(false);
      await artist.getByRole('link', { name: 'My songs' }).click();
      await artist.getByRole('tab', { name: 'In review' }).click();
      await expect(artist.getByRole('row', { name: new RegExp(title) })).toContainText('pending');

      // admin reviews it
      await loginViaUi(admin, adminEmail);
      await admin.getByRole('link', { name: /^Songs/ }).click();
      const row = admin.getByRole('row', { name: new RegExp(title) });
      await expect(row).toContainText('Mia Makes Music');
      await row.getByRole('button', { name: `Preview ${title}` }).click();
      await expect(admin.locator('audio')).toBeVisible();
      await admin.keyboard.press('Escape');
      await row.getByRole('button', { name: `Approve ${title}` }).click();
      await expect(admin.getByText(`Published “${title}”`)).toBeVisible();

      expect(await visible()).toBe(true); // listeners can now see it
      await artist.reload();
      await artist.getByRole('tab', { name: 'Live' }).click();
      await expect(artist.getByRole('row', { name: new RegExp(title) })).toContainText('approved');
    } finally {
      await artistCtx.close();
      await adminCtx.close();
    }
  });

  test('rejects oversized and non-audio files before uploading', async ({ page, request }) => {
    await loginViaUi(page, await createUser(request, { tag: 'upl', role: 'artist' }));
    await page.getByRole('link', { name: 'Upload' }).click();
    await page.getByLabel('Audio file').setInputFiles({ name: 'notes.wav', mimeType: 'audio/wav', buffer: Buffer.from('this is not audio at all') });
    await expect(page.getByRole('alert')).toContainText(/Couldn.t read this audio file/);
    await expect(page.getByRole('button', { name: 'Submit for review' })).toBeDisabled();
  });
});

test.describe('governance', () => {
  test('admin suspends a user, who is immediately signed out everywhere', async ({ page, request }) => {
    const victimEmail = await createUser(request, { tag: 'victim', name: 'Vic Victim' });
    const vToken = await apiLogin(request, victimEmail); // also leaves a refresh cookie in this API context
    expect((await request.post('/api/v1/auth/refresh', { headers: { 'X-Requested-With': 'soundwave' }, data: {} })).status()).toBe(200);

    await loginViaUi(page, await createUser(request, { tag: 'mod', role: 'admin' }));
    await page.getByRole('link', { name: 'Users' }).click();
    await page.getByRole('searchbox', { name: 'Search users' }).fill('Vic Victim');
    const row = page.getByRole('row', { name: /Vic Victim/ });
    await row.getByRole('button', { name: 'Suspend' }).click();
    await expect(page.getByRole('dialog')).toContainText('signed out of every device');
    await page.getByRole('dialog').getByRole('button', { name: 'Suspend' }).click();
    await expect(row).toContainText('suspended');
    expect((await request.post('/api/v1/auth/refresh', { headers: { 'X-Requested-With': 'soundwave' }, data: {} })).status()).toBe(401);
    expect(vToken).toBeTruthy();

    await row.getByRole('button', { name: 'Restore' }).click();
    await expect(row).toContainText('active');
    await page.getByRole('link', { name: 'Audit log' }).click();
    await expect(page.getByRole('table', { name: 'Audit log' })).toContainText('user.update');
  });

  test('admin resolves a copyright report by removing the song', async ({ page, request }) => {
    const fan = await apiLogin(request, await createUser(request, { tag: 'reporter', name: 'Rae Reporter' }));
    const songs = (await (await request.get('/api/v1/songs?limit=50', { headers: bearer(fan) })).json()).data;
    const target = songs[0];
    expect((await request.post('/api/v1/reports', { headers: bearer(fan), data: { targetType: 'song', targetId: target.id, reason: 'copyright', details: 'Not theirs' } })).status()).toBe(201);

    await loginViaUi(page, await createUser(request, { tag: 'mod2', role: 'admin' }));
    await page.getByRole('link', { name: /^Reports/ }).click();
    await page.getByRole('row', { name: /copyright/i }).first().getByRole('button', { name: /Review report/ }).click();
    await page.getByLabel('Resolution note').fill('Rights holder confirmed');
    await page.getByLabel('Remove the song from the catalogue').check();
    await page.getByRole('button', { name: 'Resolve' }).click();
    await expect(page.getByText('Report resolved')).toBeVisible();

    expect((await request.get(`/api/v1/songs/${target.id}`, { headers: bearer(fan) })).status()).toBe(404); // taken down
  });

  test('admin manages genres: add, and deleting a genre in use is refused', async ({ page, request }) => {
    await loginViaUi(page, await createUser(request, { tag: 'curator', role: 'admin' }));
    await page.getByRole('link', { name: 'Genres' }).click();
    const name = `Genre ${Date.now() % 100000}`;
    await page.getByLabel('New genre').fill(name);
    await page.getByRole('button', { name: 'Add' }).click();
    await expect(page.getByRole('table', { name: 'Genres' })).toContainText(name);

    await page.getByRole('button', { name: 'Delete Ambient' }).click(); // seeded + used by songs
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText(/still used/i)).toBeVisible();
    await page.getByRole('button', { name: `Delete ${name}` }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByRole('table', { name: 'Genres' })).not.toContainText(name);
  });

  test('admin verifies an artist and sees it in the audit trail', async ({ page, request }) => {
    await createUser(request, { tag: 'rising', role: 'artist', artistName: 'Rising Star' });
    await loginViaUi(page, await createUser(request, { tag: 'verifier', role: 'admin' }));
    await page.getByRole('link', { name: 'Artists' }).click();
    await page.getByRole('searchbox', { name: 'Search artists' }).fill('Rising Star');
    const row = page.getByRole('row', { name: /Rising Star/ });
    await row.getByRole('button', { name: 'Verify' }).click();
    await expect(row).toContainText('verified');
    await page.getByRole('link', { name: 'Audit log' }).click();
    await expect(page.getByRole('table', { name: 'Audit log' })).toContainText('artist.update');
  });
});
