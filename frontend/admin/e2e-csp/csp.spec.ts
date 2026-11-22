import { expect, test, type Page } from '@playwright/test';
import { createUser, loginViaUi } from '../e2e/helpers';

/** Records every CSP violation the page reports (the browser fires `securitypolicyviolation` for each blocked load or script). */
async function watchViolations(page: Page) {
  await page.addInitScript(() => {
    (window as unknown as { __csp: string[] }).__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => (window as unknown as { __csp: string[] }).__csp.push(`${e.violatedDirective} blocked ${e.blockedURI || 'inline'} at ${e.sourceFile}:${e.lineNumber}:${e.columnNumber}`));
  });
  return () => page.evaluate(() => (window as unknown as { __csp: string[] }).__csp);
}

test.describe('content security policy (production build, shipped policy)', () => {
  test('the policy header is present on the app shell', async ({ request }) => {
    const res = await request.get('/');
    const csp = res.headers()['content-security-policy'] ?? '';
    expect(csp).toContain("script-src 'self' https://apis.google.com");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
  });

  test('normal use triggers no violations: sign-in and every studio screen', async ({ page, request }) => {
    const violations = await watchViolations(page);
    const email = await createUser(request, { tag: 'csp-admin', role: 'admin' });
    await loginViaUi(page, email);
    for (const path of ['/', '/songs', '/upload', '/artists', '/albums', '/genres', '/users', '/reports', '/subscriptions', '/audit']) {
      await page.goto(path);
      await page.getByRole('heading', { level: 1 }).first().waitFor();
      await page.waitForLoadState('networkidle');
    }
    expect(await violations()).toEqual([]);
  });

  test('the policy has teeth: an injected inline script or handler is blocked', async ({ page }) => {
    const violations = await watchViolations(page);
    await page.goto('/login');
    await page.evaluate(() => {
      (window as unknown as { __pwned: boolean }).__pwned = false;
      document.body.insertAdjacentHTML('beforeend', '<img src="x" onerror="window.__pwned = true">');
      const s = document.createElement('script');
      s.textContent = 'window.__pwned = true';
      document.body.appendChild(s);
      const f = document.createElement('script');
      f.src = 'https://evil.example/x.js';
      document.body.appendChild(f);
    });
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => (window as unknown as { __pwned: boolean }).__pwned)).toBe(false);
    const seen = (await violations()).join('\n');
    expect(seen).toMatch(/script-src/);
  });
});
