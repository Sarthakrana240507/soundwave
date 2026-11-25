import { expect, test } from '@playwright/test';
import { createVerifiedUser, loginViaUi } from './helpers';

/**
 * The purchase flow against the built-in DEMO payment provider (PAYMENT_DEMO=true on the test backend): a real browser buys a plan on the
 * practice payment page, the real webhook handler switches the plan on, and cancelling is scheduled for the end of the period.
 * Nothing here talks to Razorpay or moves money.
 */
test('subscribe on the demo payment page, get the plan, then cancel renewal', async ({ page, request }) => {
  const email = await createVerifiedUser(request, { name: 'Demo Buyer' });
  await loginViaUi(page, email);
  await page.goto('/premium');

  await expect(page.getByRole('note')).toContainText(/simulated.*no money moves/i);
  const premium = page.getByRole('region', { name: 'Premium' });
  await expect(premium).toContainText('₹119');
  await expect(page.getByText(/Your plan:/)).toContainText('free');

  // Subscribe -> the browser is sent to the practice page, which says what it is
  await premium.getByRole('button', { name: 'Subscribe' }).click();
  await page.waitForURL(/\/__demo\/razorpay\/pay\/sub_Demo/);
  await expect(page.getByText('DEMO MODE')).toBeVisible();
  await expect(page.getByText('119.00')).toBeVisible();

  // a failed attempt changes nothing and can be retried
  await page.getByRole('button', { name: 'Simulate a failed payment' }).click();
  await expect(page.getByRole('heading', { name: 'Payment failed' })).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();

  await page.getByRole('button', { name: 'Pay (simulate success)' }).click();
  await expect(page.getByRole('heading', { name: 'Payment successful' })).toBeVisible();

  // back in the app the plan is now Premium (set by the webhook, not by anything the browser said)
  await page.goto('/premium');
  await expect(page.getByText(/Your plan:/)).toContainText('premium');
  await expect(page.getByText(/Your plan:/)).toContainText('active');
  await expect(page.getByRole('region', { name: 'Family' }).getByRole('button')).toBeDisabled(); // cannot buy on top

  // Razorpay has no portal: the app offers its own cancel, which runs to the end of the paid period
  page.once('dialog', (d) => void d.accept());
  await premium.getByRole('button', { name: 'Cancel subscription' }).click();
  await expect(premium.getByRole('button', { name: /^Ends / })).toBeDisabled();
  await expect(page.getByText(/Your plan:/)).toContainText('premium'); // still premium until the period ends
});
