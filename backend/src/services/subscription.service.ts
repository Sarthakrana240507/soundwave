import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { env } from '../config/env.js';
import { Subscription, User } from '../models/index.js';
import { AppError, badRequest, notFound } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { billingService } from './billing.service.js';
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

export const subscriptionService = {
  plans: () => Object.entries(PLANS).map(([id, p]) => ({ id, label: p.label, priceMonthlyUsd: p.priceMonthlyUsd, entitlements: p.entitlements })),

  async me(userId: string) {
    const [user, sub] = await Promise.all([User.findById(userId).select('plan').lean(), Subscription.findOne({ userId }).sort({ updatedAt: -1 }).lean()]);
    if (!user) throw notFound('User');
    return {
      plan: user.plan,
      entitlements: entitlementsFor(user.plan),
      checkoutPlans: billingService.availablePlans(),
      subscription: sub ? { status: sub.status, provider: sub.provider, currentPeriodEnd: sub.currentPeriodEnd ?? null } : null,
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

    const eventAt = new Date(created * 1000);
    const next = type.endsWith('deleted') ? { plan: 'free' as Plan, status: 'canceled' as const } : toPlan(obj.status, paidPlan);

    // Atomic idempotency + ordering guard: only apply if this event is new and not older than the last one applied.
    const filter = { provider: 'stripe' as const, providerSubscriptionId: obj.id };
    const existing = await Subscription.findOne(filter).select('processedEventIds lastEventAt').lean();
    if (existing?.processedEventIds.includes(eventId)) return { handled: false, reason: 'duplicate' };
    if (existing?.lastEventAt && existing.lastEventAt > eventAt) return { handled: false, reason: 'stale' };

    try {
      await Subscription.findOneAndUpdate(
        filter,
        {
          $set: { userId: user._id, plan: paidPlan, ...(obj.customer ? { providerCustomerId: obj.customer } : {}), status: next.status, currentPeriodEnd: periodEndSec ? new Date(periodEndSec * 1000) : undefined, lastEventAt: eventAt },
          $push: { processedEventIds: { $each: [eventId], $slice: -50 } },
        },
        { upsert: true },
      );
    } catch (e) {
      if ((e as { code?: number }).code === 11000) return { handled: false, reason: 'duplicate' }; // concurrent first delivery
      throw e;
    }
    await User.updateOne({ _id: user._id }, { $set: { plan: next.plan } });
    if (user.plan !== next.plan) {
      await notify({ userId: String(user._id), type: 'system', title: next.plan === 'free' ? 'Your subscription has ended' : `Welcome to ${PLANS[next.plan].label}`, body: next.plan === 'free' ? 'You are back on the Free plan.' : 'Your new features are now active.', idempotencyKey: `plan:${eventId}` });
    }
    logger.info({ userId: String(user._id), plan: next.plan, eventId }, 'Subscription updated from webhook');
    return { handled: true, plan: next.plan };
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

