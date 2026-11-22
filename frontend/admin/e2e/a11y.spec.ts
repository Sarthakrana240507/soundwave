import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { createUser, loginViaUi } from './helpers';

/**
 * Automated accessibility audit (axe-core, WCAG 2.0/2.1 A + AA) of the admin and artist studio screens, in light and dark.
 * This does not replace a screen-reader pass or a keyboard walkthrough; see docs/testing.
 */
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function audit(page: Page, label: string) {
  await expect(page.locator('.skeleton')).toHaveCount(0); // audit loaded content, not loading placeholders
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const summary = violations.map((v) => `  [${v.impact}] ${v.id}: ${v.help} (${v.nodes.length}×) e.g. ${v.nodes.slice(0, 3).map((n) => n.html.slice(0, 150)).join('  |  ')}`);
  expect(violations, `${label}\n${summary.join('\n')}`).toEqual([]);
}

const ADMIN = ['/', '/songs', '/upload', '/artists', '/albums', '/genres', '/users', '/reports', '/subscriptions', '/audit'];
const ARTIST = ['/', '/my/songs', '/my/upload', '/my/albums', '/my/profile'];

test.describe('accessibility (axe)', () => {
  for (const scheme of ['light', 'dark'] as const) {
    test(`sign-in, ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await page.goto('/login');
      await page.getByRole('heading', { level: 1 }).waitFor();
      await audit(page, `/login (${scheme})`);
    });

    for (const [role, paths] of [['admin', ADMIN], ['artist', ARTIST]] as const) {
      test(`${role} screens, ${scheme}`, async ({ page, request }) => {
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
        const email = await createUser(request, { tag: `a11y-${role}`, role, artistName: role === 'artist' ? 'Axe Artist' : undefined });
        await loginViaUi(page, email);
        await expect(page.getByRole('navigation').first()).toBeVisible(); // the studio shell, not the sign-in page (which also has an h1)
        for (const path of paths) {
          await page.goto(path);
          await expect(page).toHaveURL((u) => u.pathname === path); // an auth redirect would land on /login and audit the wrong page
          await expect(page.getByRole('navigation').first()).toBeVisible();
          await page.getByRole('heading', { level: 1 }).first().waitFor();
          await page.waitForLoadState('networkidle');
          await audit(page, `${role} ${path} (${scheme})`);
        }
      });
    }
  }
});
