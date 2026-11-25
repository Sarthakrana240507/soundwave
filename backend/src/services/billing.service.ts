import { env } from '../config/env.js';
import { Subscription, User } from '../models/index.js';
import { AppError, notFound } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import type { Plan } from './entitlement.service.js';
import { paymentHttp as http } from './paymentHttp.js';
import { razorpayService } from './razorpay.service.js';

export { setPaymentHttp, type Http } from './paymentHttp.js';

export type PaidPlan = Exclude<Plan, 'free'>;

const STRIPE = 'https://api.stripe.com';
const priceFor = (plan: PaidPlan) => ({ premium: env.STRIPE_PRICE_PREMIUM, family: env.STRIPE_PRICE_FAMILY, student: env.STRIPE_PRICE_STUDENT })[plan];

function requireConfigured() {
  if (!env.STRIPE_SECRET_KEY) throw new AppError(503, 'PAYMENTS_NOT_CONFIGURED', 'Payments are not available right now');
  return env.STRIPE_SECRET_KEY;
}

/** Stripe's API is form-encoded with bracketed keys. */
function form(fields: Record<string, string | undefined>) {
  return new URLSearchParams(Object.entries(fields).filter((e): e is [string, string] => e[1] !== undefined)).toString();
}

async function stripePost(path: string, fields: Record<string, string | undefined>, idempotencyKey?: string): Promise<Record<string, unknown>> {
  const key = requireConfigured();
  let res;
  try {
    res = await http(`${STRIPE}${path}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/x-www-form-urlencoded', ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}) },
      body: form(fields),
    });
  } catch (err) {
    logger.error({ err: (err as Error).message, path }, 'Payment provider unreachable');
    throw new AppError(502, 'PAYMENT_PROVIDER_ERROR', 'The payment provider is unavailable. Try again shortly.');
  }
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.status >= 400) {
    // Log the provider's reason for us; tell the client nothing that could leak configuration.
    logger.error({ status: res.status, providerError: (body.error as { message?: string } | undefined)?.message, path }, 'Payment provider rejected request');
    throw new AppError(502, 'PAYMENT_PROVIDER_ERROR', 'We could not start the payment. Try again shortly.');
  }
  return body;
}

/** Only ever hand the client a Stripe-hosted https URL — never something derived from a response we did not expect. */
function safeUrl(url: unknown): string {
  try {
    const u = new URL(String(url));
    if (u.protocol === 'https:' && (u.hostname === 'stripe.com' || u.hostname.endsWith('.stripe.com'))) return u.toString();
  } catch { /* fall through */ }
  logger.error('Payment provider returned an unexpected URL');
  throw new AppError(502, 'PAYMENT_PROVIDER_ERROR', 'We could not start the payment. Try again shortly.');
}

export type PaymentProvider = 'razorpay' | 'stripe';

/** Which provider sells subscriptions: PAYMENT_PROVIDER if set, else whichever has credentials (Razorpay first), else none. */
const activeProvider = (): PaymentProvider | null => {
  if (env.PAYMENT_PROVIDER) return env.PAYMENT_PROVIDER;
  if (razorpayService.configured()) return 'razorpay';
  if (env.STRIPE_SECRET_KEY) return 'stripe';
  return null;
};

export const billingService = {
  provider: activeProvider,
  configured: () => activeProvider() !== null,

  /** Currency the plans are sold in. Razorpay sells in INR; Stripe prices are configured in the Stripe dashboard (shown as USD). */
  currency: (): 'INR' | 'USD' => (activeProvider() === 'razorpay' ? 'INR' : 'USD'),

  /** Which plan a Stripe price id belongs to (from server config), or undefined if it is not one of ours. */
  planForPrice(priceId: string | undefined): PaidPlan | undefined {
    if (!priceId) return undefined;
    return (['premium', 'family', 'student'] as const).find((p) => priceFor(p) === priceId);
  },

  /** Plans that can really be bought right now. Clients enable "Subscribe" from this, so it never promises what would fail. */
  availablePlans(): PaidPlan[] {
    if (activeProvider() === 'razorpay') return razorpayService.availablePlans();
    if (activeProvider() !== 'stripe') return [];
    if (!env.STRIPE_SECRET_KEY || !env.CHECKOUT_SUCCESS_URL || !env.CHECKOUT_CANCEL_URL) return [];
    return (['premium', 'family', 'student'] as const).filter((p) => !!priceFor(p));
  },

  /**
   * Starts a hosted Checkout for a paid plan. The price and redirect URLs come from server config, not the request,
   * and the plan itself only changes later, when the signed webhook arrives.
   */
  async createCheckout(userId: string, plan: PaidPlan) {
    if (activeProvider() === 'razorpay') return razorpayService.createCheckout(userId, plan);
    requireConfigured();
    const price = priceFor(plan);
    if (!price || !env.CHECKOUT_SUCCESS_URL || !env.CHECKOUT_CANCEL_URL) throw new AppError(503, 'PLAN_UNAVAILABLE', 'This plan is not available for purchase yet');
    const user = await User.findOne({ _id: userId, status: 'active' }).select('email plan').lean();
    if (!user) throw notFound('User');
    const existing = await Subscription.findOne({ userId, provider: 'stripe', status: { $in: ['active', 'past_due'] } }).select('providerCustomerId').lean();
    if (existing) throw new AppError(409, 'ALREADY_SUBSCRIBED', 'You already have a subscription. Manage it from your billing settings.');
    const prior = await Subscription.findOne({ userId, provider: 'stripe', providerCustomerId: { $exists: true } }).select('providerCustomerId').lean();

    // Same user + plan within the same 5-minute window reuses one session: a double tap can't create two.
    const bucket = Math.floor(Date.now() / 300_000);
    const session = await stripePost(
      '/v1/checkout/sessions',
      {
        mode: 'subscription',
        'line_items[0][price]': price,
        'line_items[0][quantity]': '1',
        success_url: env.CHECKOUT_SUCCESS_URL,
        cancel_url: env.CHECKOUT_CANCEL_URL,
        client_reference_id: userId,
        ...(prior?.providerCustomerId ? { customer: prior.providerCustomerId } : { customer_email: user.email }),
        // The webhook reads these from the *subscription*, so they must be set there (not just on the session).
        'subscription_data[metadata][userId]': userId,
        'subscription_data[metadata][plan]': plan,
        'metadata[userId]': userId,
        'metadata[plan]': plan,
        allow_promotion_codes: 'true',
      },
      `checkout:${userId}:${plan}:${bucket}`,
    );
    return { url: safeUrl(session.url) };
  },

  /** Stripe's hosted page to change card, switch plan or cancel. Needs a customer id learned from a verified webhook. */
  async createPortal(userId: string) {
    if (activeProvider() === 'razorpay') throw new AppError(404, 'NO_PORTAL', 'There is no billing portal. Use "Cancel subscription" to stop renewal.');
    requireConfigured();
    if (!env.BILLING_RETURN_URL) throw new AppError(503, 'PLAN_UNAVAILABLE', 'Billing management is not available yet');
    const sub = await Subscription.findOne({ userId, provider: 'stripe', providerCustomerId: { $exists: true } }).sort({ updatedAt: -1 }).select('providerCustomerId').lean();
    if (!sub?.providerCustomerId) throw new AppError(404, 'NO_BILLING_ACCOUNT', 'You do not have a paid subscription to manage');
    const session = await stripePost('/v1/billing_portal/sessions', { customer: sub.providerCustomerId, return_url: env.BILLING_RETURN_URL });
    return { url: safeUrl(session.url) };
  },

  /** Stop renewal (Razorpay). With Stripe, cancelling is done in its billing portal. */
  async cancel(userId: string) {
    if (activeProvider() === 'razorpay') return razorpayService.cancel(userId);
    throw new AppError(404, 'NO_CANCEL', 'Manage your subscription from the billing portal.');
  },
};
