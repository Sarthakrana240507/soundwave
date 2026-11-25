/**
 * LIVE Stripe check (TEST MODE ONLY). Runs the real API (in-memory MongoDB, fake identity provider) against the real Stripe API using
 * the key in backend/.env, and walks the whole billing loop with real Stripe objects:
 *
 *   checkout session created -> real subscription (Stripe's test card) -> the REAL subscription events Stripe produced are fetched
 *   from Stripe and delivered to our webhook handler -> plan changes -> billing-portal session -> plan switch -> cancellation.
 *
 *   cd backend && npx tsx tests/e2e/stripe-live.ts
 *
 * Needs STRIPE_SECRET_KEY in backend/.env and it MUST be a test key (sk_test_… or rk_test_…); anything else is refused. Missing
 * STRIPE_PRICE_PREMIUM/FAMILY/STUDENT are created in your Stripe test account (products named "SoundWave … (test)", looked up by
 * lookup_key so reruns reuse them) and appended to backend/.env. A throwaway customer and subscription are created and always removed.
 * Prints PASS/FAIL per step. Never prints the key. No money moves: test mode, Stripe's `pm_card_visa` test payment method.
 *
 * What this does NOT cover: Stripe *delivering* webhooks to a public URL (events are fetched via the API and signed locally with
 * PAYMENT_WEBHOOK_SECRET, so our signature check runs against our own signature, not Stripe's), and the hosted pages' UI.
 */
import { appendFileSync, readFileSync } from 'node:fs';
import { createHmac, randomBytes } from 'node:crypto';
import { join } from 'node:path';

process.env.NODE_ENV = 'test'; // relaxes rate limits only
process.env.MONGODB_URI = 'mongodb://placeholder/stripe-live';
process.env.PAYMENT_WEBHOOK_SECRET = `whsec_local_${randomBytes(16).toString('hex')}`; // OUR secret: we sign the events we replay
process.env.CHECKOUT_SUCCESS_URL ||= 'https://example.com/premium/success';
process.env.CHECKOUT_CANCEL_URL ||= 'https://example.com/premium';
process.env.BILLING_RETURN_URL ||= 'https://example.com/settings';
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

const key = env.STRIPE_SECRET_KEY;
if (!key) { console.error('STRIPE_SECRET_KEY is not set in backend/.env'); process.exit(2); }
if (!/^(sk|rk)_test_/.test(key)) { console.error('Refusing to run: STRIPE_SECRET_KEY is not a TEST-mode key (it must start with sk_test_ or rk_test_).'); process.exit(2); }

const mutableEnv = env as unknown as Record<string, string | undefined>;
const STRIPE = 'https://api.stripe.com';
const enc = (o: Record<string, string>) => new URLSearchParams(o).toString();
async function sx(method: 'GET' | 'POST' | 'DELETE', path: string, fields: Record<string, string> = {}): Promise<any> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const url = method === 'GET' && Object.keys(fields).length ? `${STRIPE}${path}?${enc(fields)}` : `${STRIPE}${path}`;
  const r = await fetch(url, { method, headers: { authorization: `Bearer ${key}`, ...(method === 'POST' ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) }, body: method === 'POST' ? enc(fields) : undefined });
  const j = await r.json();
  if (!r.ok) throw new Error(`Stripe ${method} ${path} -> ${r.status}: ${j?.error?.message ?? 'error'}`);
  return j;
}

let failed = 0;
const step = async (name: string, fn: () => Promise<void>) => {
  try { await fn(); console.log(`  PASS  ${name}`); } catch (e) { failed++; console.log(`  FAIL  ${name}\n        ${(e as Error).message.slice(0, 400)}`); }
};
const expectEq = (got: unknown, want: unknown, what: string) => { if (got !== want) throw new Error(`${what}: expected ${String(want)}, got ${String(got)}`); };

// ---- prices ---------------------------------------------------------------------------------------------------------------
const PAID = ['premium', 'family', 'student'] as const;
const envKey = { premium: 'STRIPE_PRICE_PREMIUM', family: 'STRIPE_PRICE_FAMILY', student: 'STRIPE_PRICE_STUDENT' } as const;
const added: string[] = [];
for (const plan of PAID) {
  if (mutableEnv[envKey[plan]]) continue;
  const lookup = `soundwave_${plan}_monthly`;
  const found = await sx('GET', '/v1/prices', { 'lookup_keys[0]': lookup, active: 'true', limit: '1' });
  let id: string = found.data[0]?.id;
  if (!id) {
    const product = await sx('POST', '/v1/products', { name: `SoundWave ${PLANS[plan].label} (test)` });
    id = (await sx('POST', '/v1/prices', { product: product.id, currency: 'usd', unit_amount: String(Math.round(PLANS[plan].priceMonthlyUsd * 100)), 'recurring[interval]': 'month', lookup_key: lookup })).id;
  }
  mutableEnv[envKey[plan]] = id;
  added.push(`${envKey[plan]}=${id}`);
}
if (added.length) {
  const envFile = join(import.meta.dirname, '../../.env');
  const existing = (() => { try { return readFileSync(envFile, 'utf8'); } catch { return ''; } })();
  const lines = added.filter((l) => !new RegExp(`^${l.split('=')[0]}=.+`, 'm').test(existing));
  if (lines.length) appendFileSync(envFile, `${existing.endsWith('\n') || !existing ? '' : '\n'}# added by tests/e2e/stripe-live.ts (Stripe TEST-mode price ids; not secret)\n${lines.join('\n')}\n`);
  console.log(`Created/looked up test prices and saved them to backend/.env: ${added.map((a) => a.split('=')[0]).join(', ')}`);
}

// ---- the app --------------------------------------------------------------------------------------------------------------
const mongod = await MongoMemoryServer.create();
await mongoose.connect(mongod.getUri(), { dbName: 'stripelive' });
const app = createApp();
const user = await User.create({ firebaseUid: `stripe-live-${Date.now()}`, email: `sw-stripe-live-${Date.now()}@example.com`, displayName: 'Stripe Live', emailVerified: true, role: 'user' });
const auth = { Authorization: `Bearer ${signAccessToken({ id: String(user._id), role: 'user', sessionId: 'sess' })}` };
const userId = String(user._id);

const hook = (body: string) => {
  const t = Math.floor(Date.now() / 1000);
  const sig = `t=${t},v1=${createHmac('sha256', process.env.PAYMENT_WEBHOOK_SECRET!).update(`${t}.${body}`).digest('hex')}`;
  return request(app).post('/api/v1/webhooks/payments').set('content-type', 'application/json').set('stripe-signature', sig).send(body);
};
/** Fetch the real event Stripe recorded for this subscription (they appear within a few seconds). */
async function realEvent(type: string, subId: string, since: number, notIn: Set<string> = new Set()): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const list = await sx('GET', '/v1/events', { type, 'created[gte]': String(since), limit: '30' });
    const ev = list.data.find((e: { id: string; data: { object: { id: string } } }) => e.data.object.id === subId && !notIn.has(e.id));
    if (ev) return JSON.stringify(ev);
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error(`Stripe never produced a ${type} event for ${subId}`);
}

let customerId = '';
let subId = '';
const seen = new Set<string>();
const since = Math.floor(Date.now() / 1000) - 5;
console.log('Live Stripe check (TEST mode, key from backend/.env)');
try {
  await step('the server reports all three plans as purchasable once Stripe is configured', async () => {
    const r = await request(app).get('/api/v1/subscriptions/me').set(auth);
    expectEq(r.status, 200, 'status');
    expectEq(JSON.stringify([...r.body.data.checkoutPlans].sort()), JSON.stringify(['family', 'premium', 'student']), 'checkoutPlans');
  });

  await step('POST /subscriptions/checkout makes real Stripe accept our Checkout Session and returns a Stripe-hosted URL', async () => {
    const r = await request(app).post('/api/v1/subscriptions/checkout').set(auth).send({ plan: 'premium' });
    expectEq(r.status, 200, `status (${r.body?.error?.code ?? ''})`);
    const url = new URL(r.body.data.url);
    expectEq(url.hostname, 'checkout.stripe.com', 'host');
    const sessionId = /\/(cs_test_[A-Za-z0-9]+)/.exec(url.pathname)?.[1];
    if (!sessionId) throw new Error('no session id in the URL');
    const session = await sx('GET', `/v1/checkout/sessions/${sessionId}`);
    expectEq(session.mode, 'subscription', 'mode');
    expectEq(session.client_reference_id, userId, 'client_reference_id');
    expectEq(session.metadata?.userId, userId, 'metadata.userId');
    expectEq(session.success_url, process.env.CHECKOUT_SUCCESS_URL, 'success_url');
    const again = await request(app).post('/api/v1/subscriptions/checkout').set(auth).send({ plan: 'premium' });
    expectEq(again.body.data.url, r.body.data.url, 'a second tap reuses the same session (idempotency key)');
  });

  await step('a real subscription with the test card is created for a throwaway customer', async () => {
    const customer = await sx('POST', '/v1/customers', { email: user.email, name: 'SoundWave live check', 'metadata[purpose]': 'sw-live-check' });
    customerId = customer.id;
    await sx('POST', '/v1/payment_methods/pm_card_visa/attach', { customer: customerId });
    await sx('POST', `/v1/customers/${customerId}`, { 'invoice_settings[default_payment_method]': 'pm_card_visa' });
    const sub = await sx('POST', '/v1/subscriptions', { customer: customerId, 'items[0][price]': mutableEnv.STRIPE_PRICE_PREMIUM!, 'metadata[userId]': userId, 'metadata[plan]': 'premium' });
    subId = sub.id;
    expectEq(sub.status, 'active', 'subscription status');
  });

  await step('the REAL customer.subscription.created event from Stripe upgrades the user and records the period end', async () => {
    const body = await realEvent('customer.subscription.created', subId, since);
    seen.add(JSON.parse(body).id);
    const r = await hook(body);
    expectEq(r.status, 200, 'webhook status');
    expectEq(r.body.handled, true, `handled (${r.body.reason ?? ''})`);
    expectEq((await User.findById(userId))?.plan, 'premium', 'plan');
    const sub = await Subscription.findOne({ providerSubscriptionId: subId });
    expectEq(sub?.providerCustomerId, customerId, 'customer id learned from the event');
    if (!sub?.currentPeriodEnd || sub.currentPeriodEnd.getTime() < Date.now()) throw new Error(`currentPeriodEnd missing or in the past: ${String(sub?.currentPeriodEnd)}`);
    const again = await hook(body);
    expectEq(again.body.reason, 'duplicate', 'redelivery is idempotent');
  });

  await step('POST /subscriptions/portal makes real Stripe create a billing-portal session', async () => {
    const r = await request(app).post('/api/v1/subscriptions/portal').set(auth).send({});
    if (r.status !== 200) throw new Error(`status ${r.status} (${r.body?.error?.code}). If Stripe says no portal configuration exists: Dashboard (test mode) → Settings → Billing → Customer portal → Save.`);
    expectEq(new URL(r.body.data.url).hostname, 'billing.stripe.com', 'host');
  });

  await step('switching plan in Stripe (family price; metadata still says premium) is reflected via the real updated event', async () => {
    const live = await sx('GET', `/v1/subscriptions/${subId}`);
    await sx('POST', `/v1/subscriptions/${subId}`, { 'items[0][id]': live.items.data[0].id, 'items[0][price]': mutableEnv.STRIPE_PRICE_FAMILY!, proration_behavior: 'none' });
    const body = await realEvent('customer.subscription.updated', subId, since, seen);
    seen.add(JSON.parse(body).id);
    const r = await hook(body);
    expectEq(r.body.handled, true, `handled (${r.body.reason ?? ''})`);
    expectEq((await User.findById(userId))?.plan, 'family', 'plan after switch');
  });

  await step('cancelling in Stripe downgrades the user via the real deleted event', async () => {
    await sx('DELETE', `/v1/subscriptions/${subId}`);
    const body = await realEvent('customer.subscription.deleted', subId, since);
    const r = await hook(body);
    expectEq(r.body.handled, true, `handled (${r.body.reason ?? ''})`);
    expectEq((await User.findById(userId))?.plan, 'free', 'plan after cancel');
  });
} finally {
  // Always remove the throwaway Stripe objects, whatever happened above.
  try { if (subId) await sx('DELETE', `/v1/subscriptions/${subId}`); } catch { /* already cancelled */ }
  try { if (customerId) await sx('DELETE', `/v1/customers/${customerId}`); } catch { /* already gone */ }
  await mongoose.disconnect();
  await mongod.stop();
}

console.log(failed ? `\n${failed} step(s) FAILED` : '\nAll live Stripe checks passed.');
process.exit(failed ? 1 : 0);
