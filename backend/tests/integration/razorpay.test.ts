import { createHmac } from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { Notification, Subscription, User } from '../../src/models/index.js';
import { setPaymentHttp, type Http } from '../../src/services/paymentHttp.js';
import { setIdentityProvider } from '../../src/services/identity.service.js';
import { makeUser } from '../helpers/catalog.js';
import { clearTestDb, startTestDb, stopTestDb } from '../helpers/db.js';
import { FakeIdentity } from '../helpers/fakes.js';

/**
 * Razorpay Subscriptions, against a FAKE of Razorpay's API and webhook format as documented. This proves our requests are well formed
 * and our handling is correct for those shapes; it does not prove Razorpay accepts them (see tests/e2e/razorpay-live.ts for that).
 */
const app = createApp();
const mutableEnv = env as unknown as Record<string, string | undefined>;
const KEYS = ['PAYMENT_PROVIDER', 'STRIPE_SECRET_KEY', 'STRIPE_PRICE_PREMIUM', 'STRIPE_PRICE_FAMILY', 'STRIPE_PRICE_STUDENT', 'RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET', 'RAZORPAY_PLAN_PREMIUM', 'RAZORPAY_PLAN_FAMILY', 'RAZORPAY_PLAN_STUDENT'] as const;
const saved: Record<string, string | undefined> = {};
const KEY_ID = 'rzp_test_FAKEKEYID12345';
const KEY_SECRET = 'FAKE-razorpay-secret-must-never-leak-0123456789';
const WH_SECRET = 'rzp-webhook-secret-0123456789abcdef';

function configure() {
  Object.assign(mutableEnv, {
    PAYMENT_PROVIDER: undefined, STRIPE_SECRET_KEY: undefined, STRIPE_PRICE_PREMIUM: undefined, STRIPE_PRICE_FAMILY: undefined, STRIPE_PRICE_STUDENT: undefined,
    RAZORPAY_KEY_ID: KEY_ID, RAZORPAY_KEY_SECRET: KEY_SECRET, RAZORPAY_WEBHOOK_SECRET: WH_SECRET,
    RAZORPAY_PLAN_PREMIUM: 'plan_Premium001', RAZORPAY_PLAN_FAMILY: 'plan_Family001', RAZORPAY_PLAN_STUDENT: undefined,
  });
}

interface Call { method: string; url: string; headers: Record<string, string>; body: Record<string, unknown> }
let calls: Call[];
let reply: { status: number; body: unknown } | (() => never);
let n = 0;
const fakeRazorpay: Http = async (url, init) => {
  calls.push({ method: init.method, url, headers: init.headers, body: init.body ? JSON.parse(init.body) : {} });
  const r = reply;
  if (typeof r === 'function') return r();
  // default: a created subscription, each with a fresh id
  if (r.status === 200 && r.body === 'auto') {
    const id = `sub_Auto${++n}`;
    return { status: 200, json: async () => ({ id, entity: 'subscription', status: 'created', short_url: `https://rzp.io/i/${id}` }) };
  }
  return { status: r.status, json: async () => r.body };
};

beforeAll(async () => { await startTestDb(); setIdentityProvider(new FakeIdentity()); });
afterAll(stopTestDb);
beforeEach(async () => {
  await clearTestDb();
  for (const k of KEYS) saved[k] = mutableEnv[k];
  configure();
  calls = [];
  reply = { status: 200, body: 'auto' };
  setPaymentHttp(fakeRazorpay);
});
afterEach(() => {
  for (const k of KEYS) mutableEnv[k] = saved[k];
  setPaymentHttp(null);
});

const checkout = (auth: Record<string, string>, body: unknown = { plan: 'premium' }) => request(app).post('/api/v1/subscriptions/checkout').set(auth).send(body as object);

describe('Razorpay checkout', () => {
  it('is honest when payments are not configured: 503, nothing is sent anywhere, no plans offered', async () => {
    for (const k of KEYS) mutableEnv[k] = undefined;
    const u = await makeUser();
    const res = await checkout(u.auth);
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('PAYMENTS_NOT_CONFIGURED');
    expect(calls).toHaveLength(0);
    expect((await request(app).get('/api/v1/subscriptions/me').set(u.auth)).body.data.checkoutPlans).toEqual([]);
  });

  it('creates a Razorpay subscription from server config and returns only its hosted page; the secret never leaks', async () => {
    const u = await makeUser();
    const res = await checkout(u.auth);
    expect(res.status).toBe(200);
    expect(new URL(res.body.data.url).hostname).toBe('rzp.io');
    expect(calls).toHaveLength(1);
    const c = calls[0]!;
    expect(c.method).toBe('POST');
    expect(c.url).toBe('https://api.razorpay.com/v1/subscriptions');
    expect(Buffer.from(c.headers.authorization!.replace('Basic ', ''), 'base64').toString()).toBe(`${KEY_ID}:${KEY_SECRET}`);
    expect(c.body).toMatchObject({ plan_id: 'plan_Premium001', quantity: 1, notes: { userId: String(u.user._id), plan: 'premium' } });
    expect(c.body.total_count).toBeGreaterThan(1);
    expect(Number(c.body.expire_by)).toBeGreaterThan(Math.floor(Date.now() / 1000) + 600);
    expect(JSON.stringify(res.body)).not.toContain(KEY_SECRET);
    expect(await Subscription.countDocuments({ userId: u.user._id, provider: 'razorpay', status: 'pending' })).toBe(1);
    expect((await User.findById(u.user._id))?.plan).toBe('free'); // starting checkout grants nothing
  });

  it('the plan id comes from server config, never the request; unknown or unconfigured plans are refused', async () => {
    const u = await makeUser();
    expect((await checkout(u.auth, { plan: 'premium', plan_id: 'plan_Evil' })).status).toBe(400); // strict body
    expect((await checkout(u.auth, { plan: 'student' })).status).toBe(503); // no RAZORPAY_PLAN_STUDENT
    expect((await checkout(u.auth, { plan: 'platinum' })).status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it('a double tap reuses the pending page instead of creating a second subscription that could be paid twice', async () => {
    const u = await makeUser();
    const a = await checkout(u.auth); const b = await checkout(u.auth);
    expect(b.body.data.url).toBe(a.body.data.url);
    expect(calls).toHaveLength(1);
  });

  it('choosing a different plan makes a new page and retires the old pending one', async () => {
    const u = await makeUser();
    const first = await checkout(u.auth, { plan: 'premium' });
    const second = await checkout(u.auth, { plan: 'family' });
    expect(second.body.data.url).not.toBe(first.body.data.url);
    const cancelCall = calls.find((c) => c.url.endsWith('/cancel'));
    expect(cancelCall?.body).toMatchObject({ cancel_at_cycle_end: 0 });
    expect(await Subscription.countDocuments({ userId: u.user._id, status: 'pending' })).toBe(1);
    expect((await Subscription.findOne({ userId: u.user._id, status: 'pending' }))?.plan).toBe('family');
  });

  it('refuses a second subscription while one is active', async () => {
    const u = await makeUser();
    await Subscription.create({ userId: u.user._id, plan: 'premium', status: 'active', provider: 'razorpay', providerSubscriptionId: 'sub_Existing1' });
    const res = await checkout(u.auth);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ALREADY_SUBSCRIBED');
    expect(calls).toHaveLength(0);
  });

  it('turns provider failures into a clean 502 without echoing the provider or the key, and never trusts a foreign URL or odd id', async () => {
    const u = await makeUser();
    reply = { status: 400, body: { error: { code: 'BAD_REQUEST_ERROR', description: `The key ${KEY_SECRET} is wrong` } } };
    const rejected = await checkout(u.auth);
    expect(rejected.status).toBe(502);
    expect(JSON.stringify(rejected.body)).not.toContain(KEY_SECRET);
    reply = { status: 200, body: { id: 'sub_Ok1', short_url: 'https://evil.example.com/pay' } };
    expect((await checkout(u.auth)).status).toBe(502);
    reply = { status: 200, body: { id: 'sub_Ok2', short_url: 'http://rzp.io/i/plain-http' } };
    expect((await checkout(u.auth)).status).toBe(502);
    reply = { status: 200, body: { id: '../../x', short_url: 'https://rzp.io/i/abc' } };
    expect((await checkout(u.auth)).status).toBe(502);
    reply = () => { throw new Error('ECONNRESET'); };
    expect((await checkout(u.auth)).status).toBe(502);
    expect(await Subscription.countDocuments({ status: 'pending' })).toBe(0);
  });
});

describe('demo payments are off by default', () => {
  it('the imitation Razorpay does not exist, and the apps are told this is not a demo', async () => {
    expect((await request(app).get('/__demo/razorpay/pay/sub_x')).status).toBe(404);
    expect((await request(app).post('/__demo/razorpay/v1/subscriptions').send({})).status).toBe(404);
    expect((await request(app).get('/__demo/mail')).status).toBe(404); // and the demo inbox does not exist either
    const u = await makeUser();
    expect((await request(app).get('/api/v1/subscriptions/me').set(u.auth)).body.data.billing.demo).toBe(false);
  });
});

describe('plans, me and cancel (Razorpay)', () => {
  it('sells in rupees and tells the apps how a plan is managed (there is no portal)', async () => {
    const u = await makeUser();
    const plans = (await request(app).get('/api/v1/subscriptions/plans').set(u.auth)).body.data;
    expect(plans.find((p: { id: string }) => p.id === 'premium')).toMatchObject({ priceMonthly: 119, currency: 'INR', priceMonthlyUsd: 9.99 });
    const me = (await request(app).get('/api/v1/subscriptions/me').set(u.auth)).body.data;
    expect(me.checkoutPlans.sort()).toEqual(['family', 'premium']);
    expect(me.billing).toEqual({ demo: false, provider: 'razorpay', currency: 'INR', manage: 'cancel' });
    const portal = await request(app).post('/api/v1/subscriptions/portal').set(u.auth);
    expect(portal.status).toBe(404);
    expect(portal.body.error.code).toBe('NO_PORTAL');
  });

  it('cancel stops renewal at the end of the paid period and does not change the plan itself', async () => {
    const u = await makeUser();
    expect((await request(app).post('/api/v1/subscriptions/cancel').set(u.auth)).status).toBe(404); // nothing to cancel
    await User.updateOne({ _id: u.user._id }, { $set: { plan: 'premium' } });
    const end = new Date(Date.now() + 20 * 86400_000);
    await Subscription.create({ userId: u.user._id, plan: 'premium', status: 'active', provider: 'razorpay', providerSubscriptionId: 'sub_Live1', currentPeriodEnd: end });
    const res = await request(app).post('/api/v1/subscriptions/cancel').set(u.auth);
    expect(res.status).toBe(200);
    expect(calls.at(-1)).toMatchObject({ url: 'https://api.razorpay.com/v1/subscriptions/sub_Live1/cancel', body: { cancel_at_cycle_end: 1 } });
    expect((await User.findById(u.user._id))?.plan).toBe('premium'); // changes only when the verified webhook says so
    expect((await Subscription.findOne({ providerSubscriptionId: 'sub_Live1' }))?.status).toBe('active');
    // the apps are told a cancel is scheduled, and asking again does not call the provider a second time
    expect((await request(app).get('/api/v1/subscriptions/me').set(u.auth)).body.data.subscription).toMatchObject({ status: 'active', cancelsAtPeriodEnd: true });
    const callsBefore = calls.length;
    expect((await request(app).post('/api/v1/subscriptions/cancel').set(u.auth)).status).toBe(200);
    expect(calls).toHaveLength(callsBefore);
  });

  it("cancel cannot touch another user's subscription", async () => {
    const a = await makeUser(); const b = await makeUser();
    await Subscription.create({ userId: a.user._id, plan: 'premium', status: 'active', provider: 'razorpay', providerSubscriptionId: 'sub_OfA' });
    expect((await request(app).post('/api/v1/subscriptions/cancel').set(b.auth)).status).toBe(404);
    expect(calls).toHaveLength(0);
  });
});

// ---- webhooks -----------------------------------------------------------------------------------------------------------
const sign = (body: string, secret = WH_SECRET) => createHmac('sha256', secret).update(body).digest('hex');
let evCounter = 0;
const rzpEvent = (userId: unknown, o: { event?: string; status?: string; subId?: string; planId?: string; notes?: unknown; created?: number; end?: number | null; customer?: string | null } = {}) =>
  JSON.stringify({
    entity: 'event', account_id: 'acc_Test', event: o.event ?? 'subscription.activated', contains: ['subscription'], created_at: o.created ?? Math.floor(Date.now() / 1000),
    payload: { subscription: { entity: {
      id: o.subId ?? 'sub_Hook1', entity: 'subscription', plan_id: o.planId ?? 'plan_Premium001', customer_id: o.customer === undefined ? 'cust_Hook1' : o.customer, status: o.status ?? 'active',
      current_end: o.end === undefined ? Math.floor(Date.now() / 1000) + 30 * 86400 : o.end, notes: o.notes ?? { userId: String(userId), plan: 'premium' },
    } } },
  });
const hook = (body: string, o: { sig?: string; eventId?: string | null } = {}) => {
  let r = request(app).post('/api/v1/webhooks/razorpay').set('content-type', 'application/json').set('x-razorpay-signature', o.sig ?? sign(body));
  if (o.eventId !== null) r = r.set('x-razorpay-event-id', o.eventId ?? `evt_${++evCounter}`);
  return r.send(body);
};

describe('Razorpay webhook', () => {
  it('rejects missing, forged and tampered signatures without touching entitlements, and is 503 when unconfigured', async () => {
    const u = await makeUser();
    const body = rzpEvent(u.user._id);
    expect((await request(app).post('/api/v1/webhooks/razorpay').set('content-type', 'application/json').send(body)).status).toBe(400);
    expect((await hook(body, { sig: sign(body, 'wrong-secret-wrong-secret') })).status).toBe(400);
    expect((await hook(body.replace('premium', 'family'), { sig: sign(body) })).status).toBe(400); // changed after signing
    expect((await hook(body, { sig: 'x' })).status).toBe(400);
    expect((await User.findById(u.user._id))?.plan).toBe('free');
    mutableEnv.RAZORPAY_WEBHOOK_SECRET = undefined;
    expect((await hook(body)).status).toBe(503);
  });

  it('subscription.activated upgrades the plan, records the period end and customer, and notifies once', async () => {
    const u = await makeUser();
    const end = Math.floor(Date.now() / 1000) + 30 * 86400;
    const res = await hook(rzpEvent(u.user._id, { end }));
    expect(res.body).toMatchObject({ received: true, handled: true, plan: 'premium' });
    expect((await User.findById(u.user._id))?.plan).toBe('premium');
    const sub = await Subscription.findOne({ providerSubscriptionId: 'sub_Hook1' });
    expect(sub).toMatchObject({ provider: 'razorpay', status: 'active', providerCustomerId: 'cust_Hook1' });
    expect(sub?.currentPeriodEnd?.getTime()).toBe(end * 1000);
    expect(await Notification.countDocuments({ userId: u.user._id, type: 'system' })).toBe(1);
    const me = await request(app).get('/api/v1/subscriptions/me').set(u.auth);
    expect(me.body.data).toMatchObject({ plan: 'premium', subscription: { status: 'active', provider: 'razorpay' } });
  });

  it('the pending checkout record becomes the active subscription (one record, no stale page link)', async () => {
    const u = await makeUser();
    const start = await checkout(u.auth);
    const subId = (await Subscription.findOne({ userId: u.user._id }))!.providerSubscriptionId!;
    expect(start.status).toBe(200);
    await hook(rzpEvent(u.user._id, { subId, notes: [] })); // Razorpay sends [] for empty notes: the recorded checkout identifies the user
    const docs = await Subscription.find({ userId: u.user._id });
    expect(docs).toHaveLength(1);
    expect(docs[0]).toMatchObject({ status: 'active', plan: 'premium' });
    expect(docs[0]!.checkoutUrl).toBeUndefined();
    expect((await User.findById(u.user._id))?.plan).toBe('premium');
  });

  it('authenticated (mandate set up, not yet charged) grants nothing; the first charge does', async () => {
    const u = await makeUser();
    const r = await hook(rzpEvent(u.user._id, { event: 'subscription.authenticated', status: 'authenticated' }));
    expect(r.body.handled).toBe(true);
    expect((await User.findById(u.user._id))?.plan).toBe('free');
    expect((await Subscription.findOne({ providerSubscriptionId: 'sub_Hook1' }))?.status).toBe('pending');
    await hook(rzpEvent(u.user._id, { event: 'subscription.charged', status: 'active', created: Math.floor(Date.now() / 1000) + 1 }));
    expect((await User.findById(u.user._id))?.plan).toBe('premium');
  });

  it('is idempotent by event id (and by body when the header is missing) and ignores older events', async () => {
    const u = await makeUser();
    const now = Math.floor(Date.now() / 1000);
    const body = rzpEvent(u.user._id, { created: now });
    expect((await hook(body, { eventId: 'evt_same' })).body.handled).toBe(true);
    expect((await hook(body, { eventId: 'evt_same' })).body.reason).toBe('duplicate');
    const noHeader = rzpEvent(u.user._id, { created: now + 5, status: 'pending', event: 'subscription.pending' });
    expect((await hook(noHeader, { eventId: null })).body.handled).toBe(true);
    expect((await hook(noHeader, { eventId: null })).body.reason).toBe('duplicate');
    // a captured, validly signed OLDER "activated" cannot be replayed to undo a later state (signatures carry no timestamp)
    const old = rzpEvent(u.user._id, { created: now - 1000 });
    expect((await hook(old)).body.reason).toBe('stale');
    expect(await Subscription.countDocuments()).toBe(1);
  });

  it('lifecycle: pending keeps access (grace), halted/cancelled/completed downgrade, expired is recorded', async () => {
    const u = await makeUser();
    const now = Math.floor(Date.now() / 1000);
    await hook(rzpEvent(u.user._id, { created: now }));
    await hook(rzpEvent(u.user._id, { event: 'subscription.pending', status: 'pending', created: now + 1 }));
    expect((await User.findById(u.user._id))?.plan).toBe('premium');
    expect((await Subscription.findOne({ providerSubscriptionId: 'sub_Hook1' }))?.status).toBe('past_due');
    await hook(rzpEvent(u.user._id, { event: 'subscription.halted', status: 'halted', created: now + 2 }));
    expect((await User.findById(u.user._id))?.plan).toBe('free');
    await hook(rzpEvent(u.user._id, { created: now + 3 }));
    expect((await User.findById(u.user._id))?.plan).toBe('premium');
    await hook(rzpEvent(u.user._id, { event: 'subscription.cancelled', status: 'cancelled', created: now + 4 }));
    expect((await User.findById(u.user._id))?.plan).toBe('free');
    expect((await Subscription.findOne({ providerSubscriptionId: 'sub_Hook1' }))?.status).toBe('canceled');
  });

  it('follows the Razorpay plan id, not the notes, so a plan change in Razorpay is reflected', async () => {
    const u = await makeUser();
    const res = await hook(rzpEvent(u.user._id, { planId: 'plan_Family001', notes: { userId: String(u.user._id), plan: 'premium' } }));
    expect(res.body).toMatchObject({ handled: true, plan: 'family' });
    expect((await User.findById(u.user._id))?.plan).toBe('family');
  });

  it('acknowledges (200) but ignores unknown users, unknown plans and unrelated events', async () => {
    const u = await makeUser();
    expect((await hook(rzpEvent('64b7f0f0f0f0f0f0f0f0f0f0'))).body.reason).toBe('unknown_user');
    expect((await hook(rzpEvent(u.user._id, { planId: 'plan_NotOurs', notes: { userId: String(u.user._id) } }))).body.reason).toBe('unknown_plan');
    expect((await hook(JSON.stringify({ event: 'payment.captured', payload: {} }))).body.reason).toBe('ignored_type');
    expect((await hook(rzpEvent(u.user._id, { notes: [] }))).body.reason).toBe('unknown_user'); // nothing identifies the user
    expect((await User.findById(u.user._id))?.plan).toBe('free');
    const bad = JSON.stringify({ event: 'subscription.activated', created_at: 1, payload: {} });
    expect((await hook(bad)).status).toBe(400); // right signature, malformed payload
  });

  it('a Stripe-signed body is not accepted on the Razorpay endpoint and vice versa', async () => {
    const u = await makeUser();
    const body = rzpEvent(u.user._id);
    const t = Math.floor(Date.now() / 1000);
    const stripeSig = `t=${t},v1=${createHmac('sha256', WH_SECRET).update(`${t}.${body}`).digest('hex')}`;
    expect((await hook(body, { sig: stripeSig })).status).toBe(400);
    mutableEnv.PAYMENT_WEBHOOK_SECRET = WH_SECRET;
    const r = await request(app).post('/api/v1/webhooks/payments').set('content-type', 'application/json').set('stripe-signature', sign(body)).send(body);
    expect(r.status).toBe(400);
  });
});
