/**
 * LIVE Razorpay check (TEST MODE ONLY). Runs the real API (in-memory MongoDB, fake identity provider) against the real Razorpay API
 * using the keys in backend/.env.
 *
 *   cd backend && npx tsx tests/e2e/razorpay-live.ts
 *
 * Needs RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in backend/.env, and the key id MUST start with `rzp_test_`; anything else is
 * refused. Missing RAZORPAY_PLAN_PREMIUM/FAMILY/STUDENT are created in your Razorpay test account (monthly, INR, named "SoundWave …
 * (test)"; reruns reuse them) and appended to backend/.env. Prints PASS/FAIL per step and never prints a key.
 *
 * What it proves against the real service: Razorpay accepts our plan and subscription requests, returns a hosted `short_url` on a
 * domain we allow, keeps our `notes`, accepts our cancel request, and our webhook parser accepts the *real* subscription objects
 * Razorpay returns (including their null fields).
 *
 * What it does NOT prove, and why: Razorpay has no API to list or replay events, and a subscription only becomes `active` after a
 * person pays on the hosted page, so (1) the webhook deliveries below are BUILT FROM the real subscription object and signed locally
 * with our own secret (our signature check runs against our signature, not Razorpay's), (2) the "activated" step flips the status
 * in that object (marked SIMULATED), and (3) the real payment, the real activated/charged payloads and Razorpay delivering to your
 * public URL are untested until you pay a test subscription through the hosted page with a public webhook URL configured.
 */
import { appendFileSync, readFileSync } from 'node:fs';
import { createHmac, randomBytes } from 'node:crypto';
import { join } from 'node:path';

process.env.NODE_ENV = 'test'; // relaxes rate limits only
process.env.MONGODB_URI = 'mongodb://placeholder/razorpay-live';
process.env.RAZORPAY_WEBHOOK_SECRET = `whsec_local_${randomBytes(16).toString('hex')}`; // OUR secret: we sign the payloads we replay
delete process.env.PAYMENT_PROVIDER;
delete process.env.STRIPE_SECRET_KEY;
delete process.env.REDIS_URL;

const { default: mongoose } = await import('mongoose');
const { MongoMemoryServer } = await import('mongodb-memory-server');
const { default: request } = await import('supertest');
const { env } = await import('../../src/config/env.js');
const { createApp } = await import('../../src/app.js');
const { Subscription, User } = await import('../../src/models/index.js');
const { signAccessToken } = await import('../../src/middlewares/auth.js');
const { PLANS } = await import('../../src/services/entitlement.service.js');
await import('../../src/services/notification.service.js');

const keyId = env.RAZORPAY_KEY_ID;
const keySecret = env.RAZORPAY_KEY_SECRET;
if (!keyId || !keySecret) { console.error('RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET are not set in backend/.env'); process.exit(2); }
if (!keyId.startsWith('rzp_test_')) { console.error('Refusing to run: RAZORPAY_KEY_ID is not a TEST key (it must start with rzp_test_).'); process.exit(2); }

const mutableEnv = env as unknown as Record<string, string | undefined>;
const API = 'https://api.razorpay.com';
async function rx(method: 'GET' | 'POST', path: string, body?: Record<string, unknown>): Promise<any> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const r = await fetch(`${API}${path}`, { method, headers: { authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  if (!r.ok) throw new Error(`Razorpay ${method} ${path} -> ${r.status}: ${j?.error?.description ?? 'error'}`);
  return j;
}

let failed = 0;
const step = async (name: string, fn: () => Promise<void>) => {
  try { await fn(); console.log(`  PASS  ${name}`); } catch (e) { failed++; console.log(`  FAIL  ${name}\n        ${(e as Error).message.slice(0, 400)}`); }
};
const expectEq = (got: unknown, want: unknown, what: string) => { if (got !== want) throw new Error(`${what}: expected ${String(want)}, got ${String(got)}`); };

// ---- plans ----------------------------------------------------------------------------------------------------------------
const PAID = ['premium', 'family', 'student'] as const;
const envKey = { premium: 'RAZORPAY_PLAN_PREMIUM', family: 'RAZORPAY_PLAN_FAMILY', student: 'RAZORPAY_PLAN_STUDENT' } as const;
const added: string[] = [];
for (const plan of PAID) {
  if (mutableEnv[envKey[plan]]) continue;
  const name = `SoundWave ${PLANS[plan].label} (test)`;
  const amount = PLANS[plan].priceMonthlyInr * 100;
  const existing = (await rx('GET', '/v1/plans?count=100')).items.find((p: { item: { name: string; amount: number; currency: string }; period: string }) => p.item.name === name && p.item.amount === amount && p.item.currency === 'INR' && p.period === 'monthly');
  const id: string = existing?.id ?? (await rx('POST', '/v1/plans', { period: 'monthly', interval: 1, item: { name, amount, currency: 'INR', description: `${PLANS[plan].label} plan, billed monthly` } })).id;
  mutableEnv[envKey[plan]] = id;
  added.push(`${envKey[plan]}=${id}`);
}
if (added.length) {
  const envFile = join(import.meta.dirname, '../../.env');
  const existing = (() => { try { return readFileSync(envFile, 'utf8'); } catch { return ''; } })();
  const lines = added.filter((l) => !new RegExp(`^${l.split('=')[0]}=.+`, 'm').test(existing));
  if (lines.length) appendFileSync(envFile, `${existing.endsWith('\n') || !existing ? '' : '\n'}# added by tests/e2e/razorpay-live.ts (Razorpay TEST-mode plan ids; not secret)\n${lines.join('\n')}\n`);
  console.log(`Created/looked up test plans and saved them to backend/.env: ${added.map((a) => a.split('=')[0]).join(', ')}`);
}

// ---- the app --------------------------------------------------------------------------------------------------------------
const mongod = await MongoMemoryServer.create();
await mongoose.connect(mongod.getUri(), { dbName: 'razorpaylive' });
const app = createApp();
const user = await User.create({ firebaseUid: `rzp-live-${Date.now()}`, email: `sw-rzp-live-${Date.now()}@example.com`, displayName: 'Razorpay Live', emailVerified: true, role: 'user' });
const auth = { Authorization: `Bearer ${signAccessToken({ id: String(user._id), role: 'user', sessionId: 'sess' })}` };
const userId = String(user._id);

let evn = 0;
const deliver = (entity: Record<string, unknown>, event: string) => {
  const body = JSON.stringify({ entity: 'event', account_id: 'acc_live_check', event, contains: ['subscription'], created_at: Math.floor(Date.now() / 1000) + (++evn), payload: { subscription: { entity } } });
  const sig = createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET!).update(body).digest('hex');
  return request(app).post('/api/v1/webhooks/razorpay').set('content-type', 'application/json').set('x-razorpay-signature', sig).set('x-razorpay-event-id', `evt_live_${Date.now()}_${evn}`).send(body);
};

const created: string[] = [];
console.log('Live Razorpay check (TEST mode, keys from backend/.env)');
try {
  await step('the server offers all configured plans, in rupees, with an in-app cancel instead of a portal', async () => {
    const me = (await request(app).get('/api/v1/subscriptions/me').set(auth)).body.data;
    expectEq(JSON.stringify([...me.checkoutPlans].sort()), JSON.stringify(['family', 'premium', 'student']), 'checkoutPlans');
    expectEq(me.billing.provider, 'razorpay', 'provider');
    expectEq(me.billing.manage, 'cancel', 'manage');
    const plans = (await request(app).get('/api/v1/subscriptions/plans').set(auth)).body.data;
    expectEq(plans.find((p: { id: string }) => p.id === 'premium').priceMonthly, PLANS.premium.priceMonthlyInr, 'premium price');
  });

  let subId = '';
  let entity: Record<string, unknown> = {};
  await step('POST /subscriptions/checkout makes real Razorpay accept our subscription and returns its hosted page', async () => {
    const r = await request(app).post('/api/v1/subscriptions/checkout').set(auth).send({ plan: 'premium' });
    expectEq(r.status, 200, `status (${r.body?.error?.code ?? ''})`);
    const host = new URL(r.body.data.url).hostname;
    if (!(host === 'rzp.io' || host.endsWith('razorpay.com'))) throw new Error(`unexpected host ${host}`);
    subId = (await Subscription.findOne({ userId, status: 'pending' }))!.providerSubscriptionId!;
    created.push(subId);
    entity = await rx('GET', `/v1/subscriptions/${subId}`);
    expectEq(entity.plan_id, mutableEnv.RAZORPAY_PLAN_PREMIUM, 'plan_id');
    expectEq(entity.status, 'created', 'status');
    expectEq((entity.notes as { userId?: string }).userId, userId, 'notes.userId survived the round trip');
    expectEq(entity.short_url, r.body.data.url, 'short_url');
    const again = await request(app).post('/api/v1/subscriptions/checkout').set(auth).send({ plan: 'premium' });
    expectEq(again.body.data.url, r.body.data.url, 'a second tap reuses the page');
  });

  await step("our webhook parser accepts Razorpay's REAL subscription object (nulls included) and, being unpaid, grants nothing", async () => {
    const r = await deliver(entity, 'subscription.authenticated');
    expectEq(r.status, 200, `status (${JSON.stringify(r.body).slice(0, 120)})`);
    expectEq(r.body.handled, true, `handled (${r.body.reason ?? ''})`);
    expectEq((await User.findById(userId))?.plan, 'free', 'plan stays free until paid');
  });

  await step('SIMULATED activation (real object, status flipped) upgrades the user through the full webhook pipeline', async () => {
    const r = await deliver({ ...entity, status: 'active', current_end: Math.floor(Date.now() / 1000) + 30 * 86400, customer_id: 'cust_simulated' }, 'subscription.activated');
    expectEq(r.body.handled, true, `handled (${r.body.reason ?? ''})`);
    expectEq((await User.findById(userId))?.plan, 'premium', 'plan');
  });

  await step('changing plan: checkout for another plan is refused while subscribed (409), so no second subscription can be paid', async () => {
    const r = await request(app).post('/api/v1/subscriptions/checkout').set(auth).send({ plan: 'family' });
    expectEq(r.status, 409, 'status');
  });

  await step('retiring a pending page: real Razorpay accepts our cancel request for an unpaid subscription', async () => {
    await Subscription.deleteMany({ userId });
    await User.updateOne({ _id: userId }, { $set: { plan: 'free' } });
    const first = await request(app).post('/api/v1/subscriptions/checkout').set(auth).send({ plan: 'premium' });
    expectEq(first.status, 200, 'first');
    const firstId = (await Subscription.findOne({ userId, status: 'pending' }))!.providerSubscriptionId!;
    created.push(firstId);
    const second = await request(app).post('/api/v1/subscriptions/checkout').set(auth).send({ plan: 'family' });
    expectEq(second.status, 200, `second (${second.body?.error?.code ?? ''})`);
    created.push((await Subscription.findOne({ userId, status: 'pending' }))!.providerSubscriptionId!);
    expectEq((await rx('GET', `/v1/subscriptions/${firstId}`)).status, 'cancelled', 'old page retired at Razorpay');
  });
} finally {
  // Always cancel the unpaid test subscriptions we created, whatever happened above.
  for (const id of created) { try { await rx('POST', `/v1/subscriptions/${id}/cancel`, { cancel_at_cycle_end: 0 }); } catch { /* already cancelled */ } }
  await mongoose.disconnect();
  await mongod.stop();
}

console.log(failed ? `\n${failed} step(s) FAILED` : '\nAll live Razorpay checks passed.');
process.exit(failed ? 1 : 0);
