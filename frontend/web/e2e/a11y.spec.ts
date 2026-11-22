import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { createVerifiedUser, loginViaUi } from './helpers';

/**
 * Automated accessibility audit (axe-core, WCAG 2.0/2.1 A + AA) of every main screen, in light and dark.
 * Automated rules catch roughly a third of accessibility problems (contrast, names, roles, labels, landmarks, focus order of
 * widgets). They do NOT replace a screen-reader pass or keyboard walkthrough; see docs/testing.
 */
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function audit(page: Page, label: string) {
  await expect(page.locator('.skeleton')).toHaveCount(0); // audit loaded content, not loading placeholders
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const summary = violations.map((v) => `  [${v.impact}] ${v.id}: ${v.help} (${v.nodes.length}×) e.g. ${v.nodes.slice(0, 3).map((n) => n.html.slice(0, 150)).join('  |  ')}`);
  expect(violations, `${label}\n${summary.join('\n')}`).toEqual([]);
}

test.describe('accessibility (axe)', () => {
  for (const scheme of ['light', 'dark'] as const) {
    test(`signed-out screens, ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      for (const path of ['/login', '/register', '/forgot-password']) {
        await page.goto(path);
        await page.getByRole('heading', { level: 1 }).waitFor();
        await audit(page, `${path} (${scheme})`);
      }
    });

    test(`signed-in screens, ${scheme}`, async ({ page, request }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      const email = await createVerifiedUser(request, { plan: 'premium' });
      await loginViaUi(page, email);
      await expect(page.getByRole('button', { name: /account menu/i })).toBeVisible(); // signed in, not still on the login page
      for (const path of ['/', '/search', '/library', '/premium', '/rooms', '/friends', '/notifications', '/settings']) {
        await page.goto(path);
        await expect(page).toHaveURL((u) => u.pathname === path); // an auth redirect would land on /login and audit the wrong page
        await expect(page.getByRole('button', { name: /account menu/i })).toBeVisible();
        await page.getByRole('heading', { level: 1 }).first().waitFor();
        await page.waitForLoadState('networkidle');
        await audit(page, `${path} (${scheme})`);
      }
    });
  }
});
