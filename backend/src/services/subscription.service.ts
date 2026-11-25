import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { env } from '../config/env.js';
import { Subscription, User } from '../models/index.js';
import { AppError, badRequest, notFound } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { billingService } from './billing.service.js';
import { razorpayService } from './razorpay.service.js';
import { entitlementsFor, PLANS, type Plan } from './entitlement.service.js';
import { notify } from './notification.service.js';

const TOLERANCE_SEC = 300;

/**
 * Stripe's scheme: header `t=<unix>,v1=<hex hmac-sha256(secret, "t.rawBody")>`. While a webhook secret is being rolled, Stripe signs with
 * both the old and the new secret and sends several `v1=` entries, so the signature is valid if ANY of them matches. Rejects replays
 * outside the tolerance.
 */
export function verifyWebhookSignature(raw: Buffer, header: string | undefined, secret: string, nowSec = Math.floor(Date.now() / 1000)): boolean {
  if (!header) return false;
  const pairs = header.split(',').map((p) => p.trim().split('=', 2) as [string, string]);
  const t = Number(pairs.find(([k]) => k === 't')?.[1]);
  const given = pairs.filter(([k, v]) => k === 'v1' && v).map(([, v]) => Buffer.from(v));
  if (!Number.isInteger(t) || !given.length || Math.abs(nowSec - t) > TOLERANCE_SEC) return false;
  const expected = Buffer.from(createHmac('sha256', secret).update(`${t}.`).update(raw).digest('hex'));
  return given.some((g) => g.length === expected.length && timingSafeEqual(expected, g));
}

/**
 * Razorpay signs the exact raw body: header `X-Razorpay-Signature` = hex HMAC-SHA256(secret, rawBody). Unlike Stripe's scheme there is
 * NO timestamp in the signature, so a captured delivery stays valid forever; replays are neutralised by event-id idempotency and the
 * `created_at` ordering guard instead (see applyUpdate).
 */
export function verifyRazorpaySignature(raw: Buffer, header: string | undefined, secret: string): boolean {
  if (!header) return false;
  const expected = Buffer.from(createHmac('sha256', secret).update(raw).digest('hex'));
  const given = Buffer.from(header.trim());
  return expected.length === given.length && timingSafeEqual(expected, given);
}

const razorpayEventSchema = z.object({
  event: z.string(),
  created_at: z.number().int(),
  payload: z.object({
    subscription: z.object({
      entity: z.object({
        id: z.string().regex(/^sub_[A-Za-z0-9]+$/),
        plan_id: z.string().optional(),
        customer_id: z.string().nullish(),
        status: z.string(),
        current_end: z.number().int().nullish(),
        // Razorpay serialises empty `notes` as [] rather than {}.
        notes: z.union([z.object({ userId: z.string().regex(/^[a-f\d]{24}$/i).optional(), plan: z.enum(['premium', 'family', 'student']).optional() }).passthrough(), z.array(z.unknown())]).optional(),
      }),
    }),
  }),
});

const toRazorpayState = (status: string, plan: Exclude<Plan, 'free'>): { plan: Plan; status: Applied['status']; keepPlan?: boolean } => {
  switch (status) {
    case 'active': return { plan, status: 'active' };
    case 'pending': return { plan, status: 'past_due' }; // a charge failed and Razorpay is retrying: grace period, keep access
    case 'created':
    case 'authenticated': return { plan: 'free', status: 'pending', keepPlan: true }; // mandate set up but not yet charged: never grants access
    case 'expired': return { plan: 'free', status: 'expired' };
    default: return { plan: 'free', status: 'canceled' }; // halted, cancelled, completed, paused
  }
};

const eventSchema = z.object({
  id: z.string().min(1).max(100),
  type: z.string(),
  created: z.number().int(),
  data: z.object({
    object: z.object({
      id: z.string().min(1).max(100),
      customer: z.string().min(1).max(100).optional(),
      status: z.string(),
      // Older Stripe API versions put the billing period on the subscription; newer ones (2025-03-31 "basil" onwards) only on its items.
      current_period_end: z.number().int().optional(),
      items: z.object({ data: z.array(z.object({ current_period_end: z.number().int().optional(), price: z.object({ id: z.string() }).optional() })) }).optional(),
      metadata: z.object({ userId: z.string().regex(/^[a-f\d]{24}$/i), plan: z.enum(['premium', 'family', 'student']).optional() }),
    }),
  }),
});

const toPlan = (status: string, plan: Plan): { plan: Plan; status: 'active' | 'past_due' | 'canceled' | 'expired' } => {
  if (status === 'active' || status === 'trialing') return { plan, status: 'active' };
  if (status === 'past_due') return { plan, status: 'past_due' }; // grace period: keep entitlements while the provider retries
  return { plan: 'free', status: status === 'incomplete_expired' ? 'expired' : 'canceled' };
};

type Applied = { plan: Plan; status: 'pending' | 'active' | 'past_due' | 'canceled' | 'expired' };

/**
 * The one place a provider event changes a subscription and the user's plan. Atomic idempotency + ordering: an event is applied only
 * if it is new and not older than the last one applied. `next.plan` may be the user's current plan for events that must not change
 * entitlements (a pending, not-yet-paid subscription).
 */
async function applyUpdate(a: {
  provider: 'stripe' | 'razorpay'; subId: string; customerId?: string; user: { _id: unknown; plan: string }; paidPlan: Exclude<Plan, 'free'>;
  next: Applied; periodEndSec?: number; eventId: string; eventAt: Date; leavePlanAlone?: boolean;
}) {
  const filter = { provider: a.provider, providerSubscriptionId: a.subId };
  const existing = await Subscription.findOne(filter).select('processedEventIds lastEventAt').lean();
  if (existing?.processedEventIds.includes(a.eventId)) return { handled: false, reason: 'duplicate' };
  if (existing?.lastEventAt && existing.lastEventAt > a.eventAt) return { handled: false, reason: 'stale' };

  try {
    await Subscription.findOneAndUpdate(
      filter,
      {
        $set: { userId: a.user._id, plan: a.paidPlan, ...(a.customerId ? { providerCustomerId: a.customerId } : {}), status: a.next.status, currentPeriodEnd: a.periodEndSec ? new Date(a.periodEndSec * 1000) : undefined, lastEventAt: a.eventAt },
        $push: { processedEventIds: { $each: [a.eventId], $slice: -50 } },
        ...(a.next.status === 'pending' ? {} : { $unset: { checkoutUrl: 1 } }),
      },
      { upsert: true },
    );
  } catch (e) {
    if ((e as { code?: number }).code === 11000) return { handled: false, reason: 'duplicate' }; // concurrent first delivery
    throw e;
  }
  if (a.leavePlanAlone) return { handled: true, plan: a.user.plan };
  await User.updateOne({ _id: a.user._id }, { $set: { plan: a.next.plan } });
  if (a.user.plan !== a.next.plan) {
    await notify({ userId: String(a.user._id), type: 'system', title: a.next.plan === 'free' ? 'Your subscription has ended' : `Welcome to ${PLANS[a.next.plan].label}`, body: a.next.plan === 'free' ? 'You are back on the Free plan.' : 'Your new features are now active.', idempotencyKey: `plan:${a.eventId}` });
  }
  logger.info({ userId: String(a.user._id), plan: a.next.plan, eventId: a.eventId, provider: a.provider }, 'Subscription updated from webhook');
  return { handled: true, plan: a.next.plan };
}

export const subscriptionService = {
  /** `priceMonthly` + `currency` are what the apps should show (INR when Razorpay is the provider); `priceMonthlyUsd` is kept for older clients. */
  plans: () => {
    const currency = billingService.currency();
    return Object.entries(PLANS).map(([id, p]) => ({ id, label: p.label, priceMonthly: currency === 'INR' ? p.priceMonthlyInr : p.priceMonthlyUsd, currency, priceMonthlyUsd: p.priceMonthlyUsd, entitlements: p.entitlements }));
  },

  async me(userId: string) {
    const [user, sub] = await Promise.all([User.findById(userId).select('plan').lean(), Subscription.findOne({ userId }).sort({ updatedAt: -1 }).lean()]);
    if (!user) throw notFound('User');
    return {
      plan: user.plan,
      entitlements: entitlementsFor(user.plan),
      checkoutPlans: billingService.availablePlans(),
      // How the customer manages a paid plan: Stripe's hosted portal, or (Razorpay has none) an in-app cancel. null = nothing to manage.
      billing: { demo: env.PAYMENT_DEMO === 'true', provider: billingService.provider(), currency: billingService.currency(), manage: billingService.provider() === 'razorpay' ? 'cancel' : billingService.provider() === 'stripe' ? 'portal' : null },
      subscription: sub ? { status: sub.status, provider: sub.provider, currentPeriodEnd: sub.currentPeriodEnd ?? null, cancelsAtPeriodEnd: !!sub.cancelRequestedAt } : null,
    };
  },

  /** Entitlements change ONLY here (verified webhook) or via admin grant — never from a client callback. */
  async handleWebhook(raw: Buffer, signature: string | undefined) {
    const secret = env.PAYMENT_WEBHOOK_SECRET;
    if (!secret) throw new AppError(503, 'PAYMENTS_NOT_CONFIGURED', 'Payment webhooks are not configured');
    if (!verifyWebhookSignature(raw, signature, secret)) throw new AppError(400, 'INVALID_SIGNATURE', 'Invalid webhook signature');

    let json: unknown;
    try {
      json = JSON.parse(raw.toString('utf8'));
    } catch {
      throw badRequest('Malformed webhook body');
    }
    const parsed = z.object({ type: z.string() }).safeParse(json);
    if (!parsed.success) throw badRequest('Malformed webhook body');
    if (!/^customer\.subscription\.(created|updated|deleted)$/.test(parsed.data.type)) return { handled: false, reason: 'ignored_type' };

    const ev = eventSchema.safeParse(json);
    if (!ev.success) throw badRequest('Webhook payload missing required fields');
    const { id: eventId, type, created, data } = ev.data;
    const obj = data.object;
    const user = await User.findOne({ _id: obj.metadata.userId, status: { $ne: 'deleted' } }).select('_id plan').lean();
    if (!user) return { handled: false, reason: 'unknown_user' }; // 200 so the provider doesn't retry forever

    // The plan is what the subscription's PRICE says (it changes if the customer switches plan in Stripe's billing portal); the
    // metadata written at checkout is only the fallback for prices this server does not know.
    const paidPlan = billingService.planForPrice(obj.items?.data[0]?.price?.id) ?? obj.metadata.plan;
    if (!paidPlan) return { handled: false, reason: 'unknown_plan' };
    const periodEndSec = obj.current_period_end ?? Math.max(0, ...(obj.items?.data ?? []).map((i) => i.current_period_end ?? 0));

    const next = type.endsWith('deleted') ? { plan: 'free' as Plan, status: 'canceled' as const } : toPlan(obj.status, paidPlan);
    return applyUpdate({ provider: 'stripe', subId: obj.id, customerId: obj.customer, user, paidPlan, next, periodEndSec, eventId, eventAt: new Date(created * 1000) });
  },

  /** Razorpay twin of [handleWebhook]. Entitlements change ONLY here (verified webhook) or via admin grant. */
  async handleRazorpayWebhook(raw: Buffer, signature: string | undefined, eventIdHeader: string | undefined) {
    const secret = env.RAZORPAY_WEBHOOK_SECRET;
    if (!secret) throw new AppError(503, 'PAYMENTS_NOT_CONFIGURED', 'Payment webhooks are not configured');
    if (!verifyRazorpaySignature(raw, signature, secret)) throw new AppError(400, 'INVALID_SIGNATURE', 'Invalid webhook signature');

    let json: unknown;
    try {
      json = JSON.parse(raw.toString('utf8'));
    } catch {
      throw badRequest('Malformed webhook body');
    }
    const head = z.object({ event: z.string() }).safeParse(json);
    if (!head.success) throw badRequest('Malformed webhook body');
    if (!/^subscription\.(authenticated|activated|charged|pending|halted|cancelled|completed|paused|resumed|updated)$/.test(head.data.event)) return { handled: false, reason: 'ignored_type' };

    const ev = razorpayEventSchema.safeParse(json);
    if (!ev.success) throw badRequest('Webhook payload missing required fields');
    const entity = ev.data.payload.subscription.entity;
    const notes = Array.isArray(entity.notes) ? {} : (entity.notes ?? {});
    // The event id Razorpay sends for idempotency; a body hash if a proxy stripped the header (identical redeliveries still dedupe).
    const eventId = eventIdHeader?.trim() || `body:${createHmac('sha256', 'event-id').update(raw).digest('hex')}`;

    // Who this is: the subscription we recorded when checkout started (trusted), else the userId we put in `notes`.
    const known = await Subscription.findOne({ provider: 'razorpay', providerSubscriptionId: entity.id }).select('userId plan').lean();
    const userId = known ? String(known.userId) : notes.userId;
    if (!userId) return { handled: false, reason: 'unknown_user' };
    const user = await User.findOne({ _id: userId, status: { $ne: 'deleted' } }).select('_id plan').lean();
    if (!user) return { handled: false, reason: 'unknown_user' }; // 200 so the provider doesn't retry forever

    // The plan is what the subscription's Razorpay plan id says; notes are the fallback for ids this server does not know.
    const paidPlan = razorpayService.planForRazorpayPlan(entity.plan_id) ?? notes.plan ?? (known?.plan !== 'free' ? known?.plan : undefined);
    if (!paidPlan) return { handled: false, reason: 'unknown_plan' };

    const state = toRazorpayState(entity.status, paidPlan);
    return applyUpdate({
      provider: 'razorpay', subId: entity.id, customerId: entity.customer_id ?? undefined, user, paidPlan,
      next: { plan: state.plan, status: state.status }, periodEndSec: entity.current_end ?? undefined, eventId, eventAt: new Date(ev.data.created_at * 1000), leavePlanAlone: state.keepPlan,
    });
  },

  /** Manual grant by an admin (support / comps). Creates a provider-less subscription with an optional end date. */
  async grant(userId: string, plan: Plan, days?: number) {
    if (!(await User.exists({ _id: userId, status: { $ne: 'deleted' } }))) throw notFound('User');
    const end = days ? new Date(Date.now() + days * 86_400_000) : undefined;
    await Subscription.findOneAndUpdate({ userId, provider: 'none' }, { $set: { plan, status: plan === 'free' ? 'canceled' : 'active', currentPeriodEnd: end } }, { upsert: true });
    await User.updateOne({ _id: userId }, { $set: { plan } });
    return { userId, plan, currentPeriodEnd: end ?? null };
  },

  /** Run periodically: expire time-boxed grants/subscriptions whose period ended, and recompute the user's plan. */
  async expireDue(now = new Date()) {
    const due = await Subscription.find({ status: 'active', currentPeriodEnd: { $lte: now } }).select('userId').lean();
    for (const s of due) {
      await Subscription.updateOne({ _id: s._id, status: 'active' }, { $set: { status: 'expired' } });
      const stillActive = await Subscription.findOne({ userId: s.userId, status: { $in: ['active', 'past_due'] } }).sort({ updatedAt: -1 }).lean();
      await User.updateOne({ _id: s.userId }, { $set: { plan: stillActive?.plan ?? 'free' } });
    }
    return due.length;
  },
};

