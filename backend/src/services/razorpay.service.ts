import { env } from '../config/env.js';
import { Subscription, User } from '../models/index.js';
import { AppError, notFound } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { paymentHttp as http } from './paymentHttp.js';

/**
 * Razorpay Subscriptions (India: INR; UPI AutoPay, cards, netbanking). Differences from Stripe that shape this file:
 *  - the hosted payment page is the `short_url` of a Subscription we create (there is no separate "checkout session");
 *  - there is no customer billing portal, so cancelling is an API call of our own (at the end of the paid period);
 *  - the plan changes only from a verified webhook, exactly as with Stripe.
 */
export type PaidPlan = 'premium' | 'family' | 'student';

export const isDemo = () => env.PAYMENT_DEMO === 'true';
/** Real Razorpay, or in demo mode this server's own imitation of it (called over HTTP exactly like the real one). */
const apiBase = () => (isDemo() ? `http://127.0.0.1:${env.PORT}/__demo/razorpay` : 'https://api.razorpay.com');
const CHECKOUT_REUSE_MS = 60 * 60_000; // a pending hosted page is reused for an hour, then a fresh one is made
const planIdFor = (plan: PaidPlan) => ({ premium: env.RAZORPAY_PLAN_PREMIUM, family: env.RAZORPAY_PLAN_FAMILY, student: env.RAZORPAY_PLAN_STUDENT })[plan];

function creds() {
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) throw new AppError(503, 'PAYMENTS_NOT_CONFIGURED', 'Payments are not available right now');
  return Buffer.from(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`).toString('base64');
}

async function rzp(method: 'GET' | 'POST', path: string, body?: Record<string, unknown>): Promise<Record<string, unknown>> {
  const auth = creds();
  let res;
  try {
    res = await http(`${apiBase()}${path}`, { method, headers: { authorization: `Basic ${auth}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : '' });
  } catch (err) {
    logger.error({ err: (err as Error).message, path }, 'Payment provider unreachable');
    throw new AppError(502, 'PAYMENT_PROVIDER_ERROR', 'The payment provider is unavailable. Try again shortly.');
  }
  const out = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.status >= 400) {
    // Log the provider's reason for us; tell the client nothing that could leak configuration.
    logger.error({ status: res.status, providerError: (out.error as { description?: string } | undefined)?.description, path }, 'Payment provider rejected request');
    throw new AppError(502, 'PAYMENT_PROVIDER_ERROR', 'We could not start the payment. Try again shortly.');
  }
  return out;
}

/** Only ever hand the client a Razorpay-hosted https URL. */
function safeUrl(url: unknown): string {
  try {
    const u = new URL(String(url));
    if (u.protocol === 'https:' && (u.hostname === 'rzp.io' || u.hostname === 'razorpay.com' || u.hostname.endsWith('.razorpay.com'))) return u.toString();
    // Demo mode only: the simulated hosted page is served by this API itself.
    if (isDemo() && u.origin === new URL(env.API_BASE_URL).origin && u.pathname.startsWith('/__demo/razorpay/pay/')) return u.toString();
  } catch { /* fall through */ }
  logger.error('Payment provider returned an unexpected URL');
  throw new AppError(502, 'PAYMENT_PROVIDER_ERROR', 'We could not start the payment. Try again shortly.');
}

export const razorpayService = {
  configured: () => !!env.RAZORPAY_KEY_ID && !!env.RAZORPAY_KEY_SECRET,

  availablePlans(): PaidPlan[] {
    if (!razorpayService.configured()) return [];
    return (['premium', 'family', 'student'] as const).filter((p) => !!planIdFor(p));
  },

  /** Which of our plans a Razorpay plan id (plan_...) belongs to, from server config. */
  planForRazorpayPlan(id: string | undefined): PaidPlan | undefined {
    if (!id) return undefined;
    return (['premium', 'family', 'student'] as const).find((p) => planIdFor(p) === id);
  },

  /**
   * Starts a hosted payment for a paid plan: creates a Razorpay Subscription (authorised and first-charged on Razorpay's page) and
   * returns its `short_url`. The plan id comes from server config, never the request. The plan itself changes only when the signed
   * webhook arrives. A double tap reuses the pending page instead of creating a second subscription that could be paid twice.
   */
  async createCheckout(userId: string, plan: PaidPlan) {
    creds();
    const planId = planIdFor(plan);
    if (!planId) throw new AppError(503, 'PLAN_UNAVAILABLE', 'This plan is not available for purchase yet');
    const user = await User.findOne({ _id: userId, status: 'active' }).select('_id').lean();
    if (!user) throw notFound('User');
    if (await Subscription.exists({ userId, provider: { $in: ['razorpay', 'stripe'] }, status: { $in: ['active', 'past_due'] } })) {
      throw new AppError(409, 'ALREADY_SUBSCRIBED', 'You already have a subscription. Manage it from your billing settings.');
    }

    const recent = new Date(Date.now() - CHECKOUT_REUSE_MS);
    const pending = await Subscription.findOne({ userId, provider: 'razorpay', status: 'pending', createdAt: { $gt: recent } }).sort({ createdAt: -1 }).lean();
    if (pending?.plan === plan && pending.checkoutUrl) return { url: safeUrl(pending.checkoutUrl) };

    const created = await rzp('POST', '/v1/subscriptions', {
      plan_id: planId,
      total_count: 120, // billing cycles (monthly): ten years; the customer can cancel any time
      quantity: 1,
      customer_notify: 1,
      expire_by: Math.floor(Date.now() / 1000) + 3600, // the hosted page stops working after an hour
      notes: { userId, plan },
    });
    const id = String(created.id ?? '');
    if (!/^sub_[A-Za-z0-9]+$/.test(id)) throw new AppError(502, 'PAYMENT_PROVIDER_ERROR', 'We could not start the payment. Try again shortly.');
    const url = safeUrl(created.short_url);
    await Subscription.updateOne({ provider: 'razorpay', providerSubscriptionId: id }, { $set: { userId, plan, status: 'pending', checkoutUrl: url } }, { upsert: true });
    // A pending page for a different plan is now stale: retire it so only one of them can ever be paid.
    if (pending?.providerSubscriptionId && pending.plan !== plan) {
      await rzp('POST', `/v1/subscriptions/${pending.providerSubscriptionId}/cancel`, { cancel_at_cycle_end: 0 }).catch(() => undefined);
      await Subscription.updateOne({ _id: pending._id, status: 'pending' }, { $set: { status: 'canceled' }, $unset: { checkoutUrl: 1 } });
    }
    return { url };
  },

  /** Razorpay has no customer portal. Cancelling stops renewal; the paid period (and the plan) run to its end. */
  async cancel(userId: string) {
    creds();
    const sub = await Subscription.findOne({ userId, provider: 'razorpay', status: { $in: ['active', 'past_due'] }, providerSubscriptionId: { $exists: true } }).sort({ updatedAt: -1 }).lean();
    if (!sub?.providerSubscriptionId) throw new AppError(404, 'NO_BILLING_ACCOUNT', 'You do not have a paid subscription to cancel');
    if (sub.cancelRequestedAt) return { cancelsAt: sub.currentPeriodEnd ?? null }; // already scheduled: answering again is harmless and avoids a pointless provider call
    await rzp('POST', `/v1/subscriptions/${sub.providerSubscriptionId}/cancel`, { cancel_at_cycle_end: 1 });
    await Subscription.updateOne({ _id: sub._id }, { $set: { cancelRequestedAt: new Date() } }); // remembered only so the apps stop offering "cancel"
    return { cancelsAt: sub.currentPeriodEnd ?? null };
  },
};
