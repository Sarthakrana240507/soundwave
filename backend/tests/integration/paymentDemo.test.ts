import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { clearTestDb, startTestDb, stopTestDb } from '../helpers/db.js';

// The whole app in DEMO payments mode: config is read once at import, so set the flag before importing any app code.
process.env.PAYMENT_DEMO = 'true';
const { createApp } = await import('../../src/app.js');
const { env, loadEnv } = await import('../../src/config/env.js');
const { Subscription, User } = await import('../../src/models/index.js');
const { setPaymentHttp } = await import('../../src/services/paymentHttp.js');
const { setIdentityProvider } = await import('../../src/services/identity.service.js');
const { makeUser } = await import('../helpers/catalog.js');
const { FakeIdentity } = await import('../helpers/fakes.js');

const app = createApp();
const PAY = '/__demo/razorpay';

// The API calls the imitation "over HTTP" exactly as it would call Razorpay; route that into this app instead of the network.
beforeAll(async () => {
  await startTestDb();
  setIdentityProvider(new FakeIdentity());
  setPaymentHttp(async (url, init) => {
    const path = new URL(url).pathname;
    const method = init.method.toLowerCase() as 'get' | 'post';
    let r = request(app)[method](path).set(init.headers);
    if (init.body) r = r.send(init.body);
    const res = await r;
    return { status: res.status, json: async () => res.body };
  });
});
afterAll(async () => { setPaymentHttp(null); await stopTestDb(); });
beforeEach(clearTestDb);

const checkout = (auth: Record<string, string>, plan = 'premium') => request(app).post('/api/v1/subscriptions/checkout').set(auth).send({ plan });
const pathOf = (url: string) => new URL(url).pathname;
const planOf = async (id: unknown) => (await User.findById(id))?.plan;

describe('demo payments mode', () => {
  it('needs no setup: fake credentials and plans are filled in, the app says it is a demo, and sells in rupees', async () => {
    expect(env.RAZORPAY_KEY_ID).toMatch(/^rzp_test_DEMO/);
    const u = await makeUser();
    const me = (await request(app).get('/api/v1/subscriptions/me').set(u.auth)).body.data;
    expect(me.billing).toEqual({ demo: true, provider: 'razorpay', currency: 'INR', manage: 'cancel' });
    expect(me.checkoutPlans.sort()).toEqual(['family', 'premium', 'student']);
  });

  it('refuses to exist in production, and is off unless asked for', () => {
    const base = { MONGODB_URI: 'mongodb://x/y', JWT_ACCESS_SECRET: 'a'.repeat(32), STREAM_URL_SECRET: 'b'.repeat(32) };
    expect(() => loadEnv({ ...base, NODE_ENV: 'production', PAYMENT_DEMO: 'true' })).toThrow(/must never run in production/);
    expect(loadEnv({ ...base }).PAYMENT_DEMO).toBe('false');
    expect(loadEnv({ ...base, PAYMENT_DEMO: 'true' }).RAZORPAY_PLAN_PREMIUM).toBe('plan_DemoPremium');
  });

  it('every page says it is a demo and no money moves; the hosted page shows the plan and price in rupees', async () => {
    const u = await makeUser();
    const url = (await checkout(u.auth)).body.data.url as string;
    expect(new URL(url).pathname).toMatch(/^\/__demo\/razorpay\/pay\/sub_Demo/);
    const html = (await request(app).get(pathOf(url))).text;
    expect(html).toContain('DEMO MODE');
    expect(html).toContain('No real payment is made');
    expect(html).toContain('119.00');
    expect(html).toContain('Premium');
    expect(await planOf(u.user._id)).toBe('free'); // opening the page grants nothing
  });

  it('the practice pages carry a CSP that lets their forms work over plain http on a LAN address or emulator (no upgrade-insecure-requests)', async () => {
    const u = await makeUser();
    const url = (await checkout(u.auth)).body.data.url as string;
    const res = await request(app).get(pathOf(url));
    const csp = res.headers['content-security-policy']!;
    expect(csp).toContain("form-action 'self'");
    expect(csp).not.toContain('upgrade-insecure-requests'); // it made form posts silently fail over http://10.0.2.2
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toMatch(/script-src/); // no scripts at all (default-src 'none')
    expect((await request(app).get('/api/v1/health/live')).headers['content-security-policy']).toContain('upgrade-insecure-requests'); // the API's own policy is unchanged
  });

  it('paying (simulated) goes through the real webhook handler: authenticated, activated, charged -> Premium with a period end', async () => {
    const u = await makeUser();
    const url = (await checkout(u.auth)).body.data.url as string;
    const done = await request(app).post(`${pathOf(url)}/success`);
    expect(done.status).toBe(200);
    expect(done.text).toContain('Payment successful');
    expect(done.text).toContain('This was a simulation');
    expect(await planOf(u.user._id)).toBe('premium');
    const sub = await Subscription.findOne({ userId: u.user._id });
    expect(sub).toMatchObject({ provider: 'razorpay', status: 'active', plan: 'premium' });
    expect(sub!.currentPeriodEnd!.getTime()).toBeGreaterThan(Date.now() + 25 * 86400_000);
    expect(sub!.providerCustomerId).toMatch(/^cust_Demo/);
    expect((await request(app).get('/api/v1/subscriptions/me').set(u.auth)).body.data).toMatchObject({ plan: 'premium', subscription: { status: 'active', provider: 'razorpay' } });
    // the link is single-use
    expect((await request(app).get(pathOf(url))).text).toContain('already used');
    expect((await request(app).post(`${pathOf(url)}/success`)).status).toBe(409);
  });

  it('a failed or abandoned payment changes nothing, and the link can be tried again', async () => {
    const u = await makeUser();
    const url = (await checkout(u.auth)).body.data.url as string;
    expect((await request(app).post(`${pathOf(url)}/failure`)).text).toContain('Payment failed');
    expect((await request(app).post(`${pathOf(url)}/abandon`)).text).toContain('Nothing was charged');
    expect(await planOf(u.user._id)).toBe('free');
    expect((await request(app).get(pathOf(url))).text).toContain('Pay (simulate success)');
  });

  it('the controls play out the rest of a subscription: failed renewal keeps access, halting ends it, renewal restores it', async () => {
    const u = await makeUser();
    const url = (await checkout(u.auth)).body.data.url as string;
    await request(app).post(`${pathOf(url)}/success`);
    const id = pathOf(url).split('/').pop()!;
    const control = (a: string) => request(app).post(`${PAY}/subscriptions/${id}/${a}`);

    await control('payment-failed');
    expect(await planOf(u.user._id)).toBe('premium'); // grace period
    expect((await Subscription.findOne({ userId: u.user._id }))?.status).toBe('past_due');
    await control('halt');
    expect(await planOf(u.user._id)).toBe('free');
    expect((await request(app).get(`${PAY}/subscriptions/${id}`)).text).toContain('not active');

    const second = (await checkout(u.auth)).body.data.url as string; // a fresh purchase after the old one ended
    await request(app).post(`${pathOf(second)}/success`);
    const id2 = pathOf(second).split('/').pop()!;
    const before = (await Subscription.findOne({ providerSubscriptionId: id2 }))!.currentPeriodEnd!.getTime();
    await request(app).post(`${PAY}/subscriptions/${id2}/renew`);
    expect((await Subscription.findOne({ providerSubscriptionId: id2 }))!.currentPeriodEnd!.getTime()).toBeGreaterThan(before + 25 * 86400_000);
    expect(await planOf(u.user._id)).toBe('premium');
  });

  it('the app\'s own cancel works end to end: scheduled now, takes effect when the period ends', async () => {
    const u = await makeUser();
    const url = (await checkout(u.auth, 'family')).body.data.url as string;
    await request(app).post(`${pathOf(url)}/success`);
    expect(await planOf(u.user._id)).toBe('family');
    expect((await request(app).post('/api/v1/subscriptions/cancel').set(u.auth)).status).toBe(200);
    expect(await planOf(u.user._id)).toBe('family'); // runs to the end of the paid period
    expect((await request(app).get('/api/v1/subscriptions/me').set(u.auth)).body.data.subscription.cancelsAtPeriodEnd).toBe(true);
    const id = pathOf(url).split('/').pop()!;
    expect((await request(app).get(`${PAY}/subscriptions/${id}`)).text).toContain('cancellation scheduled');
    await request(app).post(`${PAY}/subscriptions/${id}/end`);
    expect(await planOf(u.user._id)).toBe('free');
  });

  it('a second tap reuses the page, and one cannot buy while subscribed', async () => {
    const u = await makeUser();
    const a = (await checkout(u.auth)).body.data.url; const b = (await checkout(u.auth)).body.data.url;
    expect(b).toBe(a);
    await request(app).post(`${pathOf(a)}/success`);
    expect((await checkout(u.auth)).status).toBe(409);
  });

  it('the imitation API behaves like Razorpay at its edges: needs the key, rejects unknown plans and ids', async () => {
    expect((await request(app).post(`${PAY}/v1/subscriptions`).send({ plan_id: 'plan_DemoPremium' })).status).toBe(401);
    const basic = `Basic ${Buffer.from(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`).toString('base64')}`;
    expect((await request(app).post(`${PAY}/v1/subscriptions`).set('authorization', basic).send({ plan_id: 'plan_Nope' })).body.error.code).toBe('BAD_REQUEST_ERROR');
    expect((await request(app).get(`${PAY}/v1/subscriptions/sub_missing`).set('authorization', basic)).status).toBe(400);
    expect((await request(app).get(`${PAY}/pay/sub_missing`)).status).toBe(404);
    expect((await request(app).post(`${PAY}/subscriptions/sub_missing/renew`)).status).toBe(404);
  });
});
