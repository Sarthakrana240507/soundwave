import { createHmac } from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { Subscription } from '../../src/models/index.js';
import { setPaymentHttp, type Http } from '../../src/services/billing.service.js';
import { setIdentityProvider } from '../../src/services/identity.service.js';
import { makeUser } from '../helpers/catalog.js';
import { clearTestDb, startTestDb, stopTestDb } from '../helpers/db.js';
import { FakeIdentity } from '../helpers/fakes.js';

const app = createApp();
const mutableEnv = env as unknown as Record<string, string | undefined>;
const KEYS = ['STRIPE_SECRET_KEY', 'STRIPE_PRICE_PREMIUM', 'STRIPE_PRICE_FAMILY', 'STRIPE_PRICE_STUDENT', 'CHECKOUT_SUCCESS_URL', 'CHECKOUT_CANCEL_URL', 'BILLING_RETURN_URL'] as const;
const saved: Record<string, string | undefined> = {};
const SECRET_KEY = 'FAKE-provider-key-must-never-leak-0123456789';

function configure(extra: Record<string, string | undefined> = {}) {
  Object.assign(mutableEnv, {
    STRIPE_SECRET_KEY: SECRET_KEY, STRIPE_PRICE_PREMIUM: 'price_premium_1', STRIPE_PRICE_FAMILY: 'price_family_1', STRIPE_PRICE_STUDENT: undefined,
    CHECKOUT_SUCCESS_URL: 'https://app.soundwave.test/premium/success', CHECKOUT_CANCEL_URL: 'https://app.soundwave.test/premium', BILLING_RETURN_URL: 'https://app.soundwave.test/settings', ...extra,
  });
}

interface Call { url: string; headers: Record<string, string>; form: URLSearchParams }
let calls: Call[];
let reply: { status: number; body: unknown } | (() => never);
const fakeStripe: Http = async (url, init) => {
  calls.push({ url, headers: init.headers, form: new URLSearchParams(init.body) });
  const r = reply; // capture: `reply` is reassigned between calls
  if (typeof r === 'function') return r();
  return { status: r.status, json: async () => r.body };
};

beforeAll(async () => { await startTestDb(); setIdentityProvider(new FakeIdentity()); });
afterAll(stopTestDb);
beforeEach(async () => {
  await clearTestDb();
  for (const k of KEYS) saved[k] = mutableEnv[k];
  calls = [];
  reply = { status: 200, body: { url: 'https://checkout.stripe.com/c/pay/cs_test_123' } };
  setPaymentHttp(fakeStripe);
});
afterEach(() => {
  for (const k of KEYS) mutableEnv[k] = saved[k];
  setPaymentHttp(null);
});

const checkout = (auth: Record<string, string>, body: unknown = { plan: 'premium' }) => request(app).post('/api/v1/subscriptions/checkout').set(auth).send(body as object);

describe('POST /subscriptions/checkout', () => {
  it('is honest when payments are not configured: 503, and nothing is sent anywhere', async () => {
    for (const k of KEYS) mutableEnv[k] = undefined;
    const u = await makeUser();
    const res = await checkout(u.auth);
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('PAYMENTS_NOT_CONFIGURED');
    expect(calls).toHaveLength(0);
  });

  it('requires a signed-in user', async () => {
    configure();
    expect((await request(app).post('/api/v1/subscriptions/checkout').send({ plan: 'premium' })).status).toBe(401);
  });

  it('creates a hosted checkout for the chosen plan, with price and redirect URLs taken from server config', async () => {
    configure();
    const u = await makeUser();
    const res = await checkout(u.auth);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ url: 'https://checkout.stripe.com/c/pay/cs_test_123' });

    expect(calls).toHaveLength(1);
    const c = calls[0]!;
    expect(c.url).toBe('https://api.stripe.com/v1/checkout/sessions');
    expect(c.headers.authorization).toBe(`Bearer ${SECRET_KEY}`);
    const f = c.form;
    expect(f.get('mode')).toBe('subscription');
    expect(f.get('line_items[0][price]')).toBe('price_premium_1');
    expect(f.get('success_url')).toBe('https://app.soundwave.test/premium/success');
    expect(f.get('cancel_url')).toBe('https://app.soundwave.test/premium');
    expect(f.get('client_reference_id')).toBe(String(u.user._id));
    expect(f.get('customer_email')).toBe(u.user.email);
    // The webhook reads userId/plan from the SUBSCRIPTION's metadata, so that is where they must be.
    expect(f.get('subscription_data[metadata][userId]')).toBe(String(u.user._id));
    expect(f.get('subscription_data[metadata][plan]')).toBe('premium');
  });

  it('never exposes the provider secret in a response', async () => {
    configure();
    const u = await makeUser();
    reply = { status: 401, body: { error: { message: `Invalid API Key provided: ${SECRET_KEY}` } } };
    const res = await checkout(u.auth);
    expect(res.status).toBe(502);
    expect(JSON.stringify(res.body)).not.toContain('must-never-leak');
    expect(JSON.stringify(res.body)).not.toContain('Invalid API Key');
    expect(res.body.error.code).toBe('PAYMENT_PROVIDER_ERROR');
  });

  it('lets the client choose a plan and nothing else: no price, URL or customer overrides', async () => {
    configure();
    const u = await makeUser();
    for (const body of [
      { plan: 'premium', priceId: 'price_cheap' },
      { plan: 'premium', successUrl: 'https://evil.example/steal' },
      { plan: 'premium', userId: 'someone-else' },
      { plan: 'free' },
      { plan: 'enterprise' },
      {},
    ]) {
      expect((await checkout(u.auth, body)).status, JSON.stringify(body)).toBe(400);
    }
    expect(calls).toHaveLength(0);
  });

  it('refuses plans that have no price configured', async () => {
    configure();
    const u = await makeUser();
    const res = await checkout(u.auth, { plan: 'student' }); // STRIPE_PRICE_STUDENT unset
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('PLAN_UNAVAILABLE');
    expect(calls).toHaveLength(0);
  });

  it('refuses when the redirect URLs are not configured rather than guessing', async () => {
    configure({ CHECKOUT_SUCCESS_URL: undefined });
    const u = await makeUser();
    expect((await checkout(u.auth)).body.error.code).toBe('PLAN_UNAVAILABLE');
  });

  it('will not start a second subscription for someone who already has one', async () => {
    configure();
    const u = await makeUser();
    await Subscription.create({ userId: u.user._id, plan: 'premium', status: 'active', provider: 'stripe', providerSubscriptionId: 'sub_1', providerCustomerId: 'cus_1' });
    const res = await checkout(u.auth, { plan: 'family' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ALREADY_SUBSCRIBED');
    expect(calls).toHaveLength(0);
  });

  it('allows resubscribing after cancellation, reusing the existing Stripe customer', async () => {
    configure();
    const u = await makeUser();
    await Subscription.create({ userId: u.user._id, plan: 'premium', status: 'canceled', provider: 'stripe', providerSubscriptionId: 'sub_old', providerCustomerId: 'cus_9' });
    expect((await checkout(u.auth)).status).toBe(200);
    expect(calls[0]!.form.get('customer')).toBe('cus_9');
    expect(calls[0]!.form.get('customer_email')).toBeNull();
  });

  it('a double tap reuses one idempotency key, so Stripe creates one session', async () => {
    configure();
    const u = await makeUser();
    await checkout(u.auth);
    await checkout(u.auth);
    expect(calls[0]!.headers['idempotency-key']).toBeTruthy();
    expect(calls[0]!.headers['idempotency-key']).toBe(calls[1]!.headers['idempotency-key']);
    const other = await makeUser();
    await checkout(other.auth);
    expect(calls[2]!.headers['idempotency-key']).not.toBe(calls[0]!.headers['idempotency-key']);
  });

  it('never forwards a checkout URL that is not a Stripe-hosted https page', async () => {
    configure();
    const u = await makeUser();
    for (const bad of ['https://evil.example/pay', 'http://checkout.stripe.com/x', 'https://stripe.com.evil.example/x', 'javascript:alert(1)', undefined, 42]) {
      reply = { status: 200, body: { url: bad } };
      const res = await checkout(u.auth);
      expect(res.status, String(bad)).toBe(502);
      expect(res.body.data).toBeUndefined();
    }
  });

  it('turns a network failure into a clear 502 without details', async () => {
    configure();
    const u = await makeUser();
    reply = () => { throw new Error('connect ECONNREFUSED 10.0.0.5:443'); };
    const res = await checkout(u.auth);
    expect(res.status).toBe(502);
    expect(JSON.stringify(res.body)).not.toContain('10.0.0.5');
  });

  it('does not change the plan: only a verified webhook can do that', async () => {
    configure();
    const u = await makeUser();
    await checkout(u.auth);
    const me = await request(app).get('/api/v1/subscriptions/me').set(u.auth);
    expect(me.body.data.plan).toBe('free');
  });
});

describe('GET /subscriptions/me → checkoutPlans', () => {
  it('lists nothing when payments are not configured, so clients never offer a purchase that would fail', async () => {
    for (const k of KEYS) mutableEnv[k] = undefined;
    const u = await makeUser();
    expect((await request(app).get('/api/v1/subscriptions/me').set(u.auth)).body.data.checkoutPlans).toEqual([]);
  });

  it('lists exactly the plans that have a price and redirect URLs', async () => {
    configure(); // premium + family priced, student not
    const u = await makeUser();
    expect((await request(app).get('/api/v1/subscriptions/me').set(u.auth)).body.data.checkoutPlans).toEqual(['premium', 'family']);
    mutableEnv.CHECKOUT_CANCEL_URL = undefined;
    expect((await request(app).get('/api/v1/subscriptions/me').set(u.auth)).body.data.checkoutPlans).toEqual([]);
  });
});

describe('POST /subscriptions/portal', () => {
  const portal = (auth: Record<string, string>) => request(app).post('/api/v1/subscriptions/portal').set(auth).send({});

  it('503 when payments are not configured', async () => {
    for (const k of KEYS) mutableEnv[k] = undefined;
    const u = await makeUser();
    expect((await portal(u.auth)).body.error.code).toBe('PAYMENTS_NOT_CONFIGURED');
  });

  it('404 for someone who never paid', async () => {
    configure();
    const u = await makeUser();
    const res = await portal(u.auth);
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NO_BILLING_ACCOUNT');
    expect(calls).toHaveLength(0);
  });

  it('opens the billing portal for the stored customer, returning to the configured URL', async () => {
    configure();
    const u = await makeUser();
    await Subscription.create({ userId: u.user._id, plan: 'premium', status: 'active', provider: 'stripe', providerSubscriptionId: 'sub_1', providerCustomerId: 'cus_42' });
    reply = { status: 200, body: { url: 'https://billing.stripe.com/p/session/abc' } };
    const res = await portal(u.auth);
    expect(res.status).toBe(200);
    expect(res.body.data.url).toBe('https://billing.stripe.com/p/session/abc');
    expect(calls[0]!.url).toBe('https://api.stripe.com/v1/billing_portal/sessions');
    expect(calls[0]!.form.get('customer')).toBe('cus_42');
    expect(calls[0]!.form.get('return_url')).toBe('https://app.soundwave.test/settings');
  });

  it("never opens another user's billing account", async () => {
    configure();
    const a = await makeUser();
    const b = await makeUser();
    await Subscription.create({ userId: a.user._id, plan: 'premium', status: 'active', provider: 'stripe', providerSubscriptionId: 'sub_a', providerCustomerId: 'cus_A' });
    expect((await portal(b.auth)).status).toBe(404);
    expect(calls).toHaveLength(0);
  });
});

describe('webhook ↔ checkout link', () => {
  it('stores the Stripe customer id from a verified event, which then enables the portal', async () => {
    configure();
    const u = await makeUser();
    const body = JSON.stringify({
      id: 'evt_c1', type: 'customer.subscription.created', created: Math.floor(Date.now() / 1000),
      data: { object: { id: 'sub_77', customer: 'cus_77', status: 'active', current_period_end: Math.floor(Date.now() / 1000) + 86400, metadata: { userId: String(u.user._id), plan: 'premium' } } },
    });
    const t = Math.floor(Date.now() / 1000);
    const sig = `t=${t},v1=${createHmac('sha256', process.env.PAYMENT_WEBHOOK_SECRET!).update(`${t}.${body}`).digest('hex')}`;
    expect((await request(app).post('/api/v1/webhooks/payments').set('content-type', 'application/json').set('stripe-signature', sig).send(body)).body.handled).toBe(true);
    expect((await Subscription.findOne({ providerSubscriptionId: 'sub_77' }))?.providerCustomerId).toBe('cus_77');

    reply = { status: 200, body: { url: 'https://billing.stripe.com/p/session/xyz' } };
    expect((await request(app).post('/api/v1/subscriptions/portal').set(u.auth).send({})).status).toBe(200);
    expect(calls[0]!.form.get('customer')).toBe('cus_77');
  });
});
