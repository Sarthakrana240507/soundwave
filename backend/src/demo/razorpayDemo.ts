import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import express, { Router, type Request, type Response } from 'express';
import { env } from '../config/env.js';
import { PLANS } from '../services/entitlement.service.js';
import { subscriptionService } from '../services/subscription.service.js';
import { logger } from '../utils/logger.js';

/**
 * DEMO PAYMENTS. A small imitation of Razorpay's API and hosted payment page, so the whole purchase flow can be tried with no
 * account and no money. It exists only when PAYMENT_DEMO=true (the server refuses to start with that in production), it never talks
 * to Razorpay, and every page says so. It is deliberately NOT a faithful model of Razorpay: it follows the documented shapes closely
 * enough to exercise our code, nothing more. State is in memory and disappears on restart.
 *
 * What it does for real: our razorpay.service calls these endpoints over HTTP (same code path as production), and the "payment" pages
 * deliver properly SIGNED webhook events to our real webhook handler, so plan changes, idempotency and ordering are the real ones.
 */
interface DemoSub {
  id: string; planId: string; plan: 'premium' | 'family' | 'student'; amountPaise: number; userId: string | undefined;
  status: 'created' | 'authenticated' | 'active' | 'pending' | 'halted' | 'cancelled' | 'completed';
  notes: Record<string, string>; createdAt: number; expireBy: number; currentEnd: number | null; paidCount: number; customerId: string | null; cancelAtCycleEnd: boolean; lastEvent: number;
}
const subs = new Map<string, DemoSub>();
const PLAN_BY_ID: Record<string, DemoSub['plan']> = { plan_DemoPremium: 'premium', plan_DemoFamily: 'family', plan_DemoStudent: 'student' };
const MONTH = 30 * 86400;
const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const PATH = '/__demo/razorpay';
/** Absolute URL: only for the `short_url` the real code receives. Pages use PATH so forms stay same-origin under the strict CSP. */
const base = () => `${env.API_BASE_URL.replace(/\/$/, '')}${PATH}`;

const entity = (s: DemoSub) => ({
  id: s.id, entity: 'subscription', plan_id: s.planId, customer_id: s.customerId, status: s.status, current_start: s.currentEnd ? s.currentEnd - MONTH : null, current_end: s.currentEnd,
  ended_at: s.status === 'cancelled' ? Math.floor(Date.now() / 1000) : null, quantity: 1, notes: s.notes, charge_at: s.currentEnd, start_at: s.createdAt, end_at: null, auth_attempts: s.status === 'created' ? 0 : 1,
  total_count: 120, paid_count: s.paidCount, remaining_count: 120 - s.paidCount, short_url: `${base()}/pay/${s.id}`, has_scheduled_changes: s.cancelAtCycleEnd, created_at: s.createdAt, expire_by: s.expireBy,
});

/** Sign and deliver a webhook to the real handler, exactly as Razorpay would (hex HMAC of the raw body, event-id header). */
async function deliver(s: DemoSub, event: string) {
  const at = Math.max(Math.floor(Date.now() / 1000), s.lastEvent + 1); // strictly increasing, so ordering is always respected
  s.lastEvent = at;
  const body = JSON.stringify({ entity: 'event', account_id: 'acc_demo', event, contains: ['subscription'], created_at: at, payload: { subscription: { entity: entity(s) } } });
  const sig = createHmac('sha256', env.RAZORPAY_WEBHOOK_SECRET!).update(body).digest('hex');
  try {
    return await subscriptionService.handleRazorpayWebhook(Buffer.from(body), sig, `evt_demo_${randomBytes(8).toString('hex')}`);
  } catch (err) {
    logger.error({ err: (err as Error).message, event }, 'Demo payment webhook was rejected');
    return { handled: false, reason: 'rejected' };
  }
}

function authed(req: Request): boolean {
  const given = Buffer.from(req.header('authorization') ?? '');
  const want = Buffer.from(`Basic ${Buffer.from(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`).toString('base64')}`);
  return given.length === want.length && timingSafeEqual(given, want);
}
const rzpError = (res: Response, status: number, description: string) => res.status(status).json({ error: { code: 'BAD_REQUEST_ERROR', description } });

const page = (title: string, inner: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{font:16px/1.5 system-ui,sans-serif;margin:0;background:#f4f4f8;color:#14141f}main{max-width:460px;margin:0 auto;padding:16px}
.demo{background:#fff3cd;border:2px solid #e0a800;color:#533f03;border-radius:12px;padding:12px 14px;font-weight:600;margin:12px 0}
.card{background:#fff;border-radius:16px;padding:20px;box-shadow:0 2px 12px #0001}.amt{font-size:32px;font-weight:800}
button{font:inherit;font-weight:700;border:0;border-radius:12px;padding:12px 16px;width:100%;margin-top:10px;cursor:pointer}
.ok{background:#5b3df5;color:#fff}.no{background:#eee;color:#14141f}.warn{background:#fde2e2;color:#7a1212}small{color:#55556e}</style></head><body><main>
<div class="demo">DEMO MODE: this page imitates Razorpay's payment page. No real payment is made and no money moves.</div>${inner}</main></body></html>`;

export function razorpayDemoRouter(): Router {
  const r = Router();
  // The API's normal CSP carries `upgrade-insecure-requests`: on a plain-http demo page reached by LAN address or from the Android
  // emulator (10.0.2.2) the browser would turn every form submit into https and fail silently. These pages need only inline styles
  // and same-origin forms, so they get their own minimal policy.
  r.use((_req, res, next) => {
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
    next();
  });
  r.use(express.json({ limit: '10kb' }));
  r.use(express.urlencoded({ extended: false, limit: '10kb' }));

  // ---- the imitation API (same shapes and Basic auth as Razorpay's) ----
  r.post('/v1/subscriptions', (req, res) => {
    if (!authed(req)) return rzpError(res, 401, 'Authentication failed');
    const b = (req.body ?? {}) as { plan_id?: string; notes?: Record<string, string>; expire_by?: number };
    const plan = b.plan_id ? PLAN_BY_ID[b.plan_id] : undefined;
    if (!plan) return rzpError(res, 400, 'The id provided does not exist');
    const now = Math.floor(Date.now() / 1000);
    const id = `sub_Demo${randomBytes(7).toString('hex')}`;
    const s: DemoSub = { id, planId: b.plan_id!, plan, amountPaise: PLANS[plan].priceMonthlyInr * 100, userId: b.notes?.userId, status: 'created', notes: b.notes ?? {}, createdAt: now, expireBy: b.expire_by ?? now + 3600, currentEnd: null, paidCount: 0, customerId: null, cancelAtCycleEnd: false, lastEvent: 0 };
    subs.set(id, s);
    res.json(entity(s));
  });
  r.get('/v1/subscriptions/:id', (req, res) => {
    if (!authed(req)) return rzpError(res, 401, 'Authentication failed');
    const s = subs.get(String(req.params.id));
    return s ? res.json(entity(s)) : rzpError(res, 400, 'The id provided does not exist');
  });
  r.post('/v1/subscriptions/:id/cancel', async (req, res) => {
    if (!authed(req)) return rzpError(res, 401, 'Authentication failed');
    const s = subs.get(String(req.params.id));
    if (!s) return rzpError(res, 400, 'The id provided does not exist');
    if (s.status === 'cancelled') return rzpError(res, 400, 'Subscription is not cancellable in cancelled status.');
    const atCycleEnd = Number((req.body as { cancel_at_cycle_end?: number })?.cancel_at_cycle_end ?? 0) === 1;
    if (atCycleEnd && s.status !== 'active') return rzpError(res, 400, 'Subscription is not cancellable in this state.');
    if (atCycleEnd) s.cancelAtCycleEnd = true; // like Razorpay: stays active; the cancelled event comes at the period end (see the control page)
    else { s.status = 'cancelled'; if (s.paidCount > 0) await deliver(s, 'subscription.cancelled'); }
    res.json(entity(s));
  });

  // ---- the imitation hosted payment page ----
  r.get('/pay/:id', (req, res) => {
    const s = subs.get(String(req.params.id));
    if (!s) return res.status(404).send(page('Not found', '<div class="card">This demo payment link does not exist (the demo server keeps links only until it restarts).</div>'));
    if (s.status !== 'created') return res.send(page('Already handled', `<div class="card"><p>This payment link was already used (status: <b>${esc(s.status)}</b>).</p><a href="${PATH}/subscriptions/${esc(s.id)}">Open the demo controls</a></div>`));
    if (Math.floor(Date.now() / 1000) > s.expireBy) return res.status(410).send(page('Expired', '<div class="card">This payment link has expired. Go back to the app and tap Subscribe again.</div>'));
    res.send(page('Pay (demo)', `<div class="card"><small>SoundWave &middot; ${esc(PLANS[s.plan].label)} plan, billed monthly</small><div class="amt">&#8377;${(s.amountPaise / 100).toFixed(2)}</div>
<form method="post" action="${PATH}/pay/${esc(s.id)}/success"><button class="ok">Pay (simulate success)</button></form>
<form method="post" action="${PATH}/pay/${esc(s.id)}/failure"><button class="warn">Simulate a failed payment</button></form>
<form method="post" action="${PATH}/pay/${esc(s.id)}/abandon"><button class="no">Cancel</button></form></div>`));
  });
  r.post('/pay/:id/:outcome', async (req, res) => {
    const s = subs.get(String(req.params.id));
    if (!s || s.status !== 'created') return res.status(409).send(page('Not available', '<div class="card">This payment link is no longer available.</div>'));
    const outcome = String(req.params.outcome);
    if (outcome === 'failure') return res.send(page('Payment failed (demo)', `<div class="card"><h2>Payment failed</h2><p>Nothing was charged and your plan has not changed.</p><form method="get" action="${PATH}/pay/${esc(s.id)}"><button class="no">Try again</button></form></div>`));
    if (outcome === 'abandon') return res.send(page('Cancelled (demo)', '<div class="card"><h2>Cancelled</h2><p>Nothing was charged. You can close this tab and return to SoundWave.</p></div>'));
    if (outcome !== 'success') return res.status(404).end();
    // What Razorpay does when the mandate is set up and the first charge succeeds: authenticated, then activated and charged.
    s.status = 'authenticated'; s.customerId = `cust_Demo${randomBytes(5).toString('hex')}`;
    await deliver(s, 'subscription.authenticated');
    s.status = 'active'; s.currentEnd = Math.floor(Date.now() / 1000) + MONTH; s.paidCount = 1;
    await deliver(s, 'subscription.activated');
    await deliver(s, 'subscription.charged');
    res.send(page('Payment successful (demo)', `<div class="card"><h2>Payment successful</h2><p>This was a simulation. Return to SoundWave: your plan switches on within a few seconds.</p><a href="${PATH}/subscriptions/${esc(s.id)}">Demo controls (renewals, failures, cancellation)</a></div>`));
  });

  // ---- demo controls: trigger the later life of a subscription without waiting a month ----
  r.get('/subscriptions/:id', (req, res) => {
    const s = subs.get(String(req.params.id));
    if (!s) return res.status(404).send(page('Not found', '<div class="card">Unknown demo subscription.</div>'));
    const act = (a: string, label: string, cls: string) => `<form method="post" action="${PATH}/subscriptions/${esc(s.id)}/${a}"><button class="${cls}">${label}</button></form>`;
    res.send(page('Demo controls', `<div class="card"><h2>Demo controls</h2><p>Subscription <code>${esc(s.id)}</code><br>Plan: <b>${esc(s.plan)}</b> &middot; status: <b>${esc(s.status)}</b>${s.cancelAtCycleEnd ? ' &middot; cancellation scheduled' : ''}<br>Charges so far: ${s.paidCount}</p>
${s.status === 'active' || s.status === 'pending' ? act('renew', 'Simulate a successful renewal', 'ok') + act('payment-failed', 'Simulate a failed renewal (access continues during retries)', 'warn') + act('halt', 'Simulate retries exhausted (plan ends)', 'warn') + act('end', s.cancelAtCycleEnd ? 'Simulate the period ending (cancellation takes effect)' : 'Simulate cancellation', 'no') : '<p>This subscription is not active.</p>'}
<small>Each button sends a signed webhook to the real handler, exactly as Razorpay would.</small></div>`));
  });
  r.post('/subscriptions/:id/:action', async (req, res) => {
    const s = subs.get(String(req.params.id));
    if (!s) return res.status(404).send(page('Not found', '<div class="card">Unknown demo subscription.</div>'));
    switch (req.params.action) {
      case 'renew': if (s.status === 'active' || s.status === 'pending') { s.status = 'active'; s.currentEnd = (s.currentEnd ?? Math.floor(Date.now() / 1000)) + MONTH; s.paidCount += 1; await deliver(s, 'subscription.charged'); } break;
      case 'payment-failed': if (s.status === 'active') { s.status = 'pending'; await deliver(s, 'subscription.pending'); } break;
      case 'halt': if (s.status === 'active' || s.status === 'pending') { s.status = 'halted'; await deliver(s, 'subscription.halted'); } break;
      case 'end': if (s.status === 'active' || s.status === 'pending') { s.status = 'cancelled'; await deliver(s, 'subscription.cancelled'); } break;
      default: return res.status(404).end();
    }
    res.redirect(303, `${PATH}/subscriptions/${s.id}`);
  });
  return r;
}
