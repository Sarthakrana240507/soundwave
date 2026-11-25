import { createHmac } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { runMaintenance } from '../../src/jobs/maintenance.js';
import { Artist, AuditLog, ListeningHistory, Notification, RefreshToken, Report, Song, Subscription, User } from '../../src/models/index.js';
import { tokenService } from '../../src/services/token.service.js';
import { setIdentityProvider } from '../../src/services/identity.service.js';
import { clearTestDb, startTestDb, stopTestDb } from '../helpers/db.js';
import { makeCatalog, makeSong, makeUser } from '../helpers/catalog.js';
import { FakeIdentity } from '../helpers/fakes.js';

const app = createApp();
const SECRET = process.env.PAYMENT_WEBHOOK_SECRET!;
beforeAll(async () => { await startTestDb(); setIdentityProvider(new FakeIdentity()); });
afterAll(stopTestDb);
beforeEach(clearTestDb);

const sign = (body: string, t = Math.floor(Date.now() / 1000), secret = SECRET) => `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`;
const event = (userId: unknown, o: { id?: string; type?: string; status?: string; plan?: string; subId?: string; created?: number } = {}) =>
  JSON.stringify({
    id: o.id ?? 'evt_1', type: o.type ?? 'customer.subscription.created', created: o.created ?? Math.floor(Date.now() / 1000),
    data: { object: { id: o.subId ?? 'sub_1', status: o.status ?? 'active', current_period_end: Math.floor(Date.now() / 1000) + 30 * 86400, metadata: { userId: String(userId), plan: o.plan ?? 'premium' } } },
  });
const hook = (body: string, sig?: string) => request(app).post('/api/v1/webhooks/payments').set('content-type', 'application/json').set('stripe-signature', sig ?? sign(body)).send(body);

describe('payment webhooks', () => {
  it('rejects missing/forged/tampered/replayed signatures without touching entitlements', async () => {
    const u = await makeUser();
    const body = event(u.user._id);
    expect((await request(app).post('/api/v1/webhooks/payments').set('content-type', 'application/json').send(body)).status).toBe(400);
    expect((await hook(body, sign(body, undefined, 'wrong-secret-wrong-secret'))).status).toBe(400);
    expect((await hook(body.replace('premium', 'family'), sign(body))).status).toBe(400); // body changed after signing
    expect((await hook(body, sign(body, Math.floor(Date.now() / 1000) - 3600))).status).toBe(400); // stale timestamp (replay)
    expect((await User.findById(u.user._id))?.plan).toBe('free');
  });

  it('upgrades the plan on a valid event, notifies once, and exposes entitlements via /subscriptions/me', async () => {
    const u = await makeUser();
    expect((await hook(event(u.user._id))).body).toMatchObject({ received: true, handled: true, plan: 'premium' });
    expect((await User.findById(u.user._id))?.plan).toBe('premium');
    const me = await request(app).get('/api/v1/subscriptions/me').set(u.auth);
    expect(me.body.data).toMatchObject({ plan: 'premium', entitlements: { offlineDownloads: true }, subscription: { status: 'active', provider: 'stripe' } });
    expect(await Notification.countDocuments({ userId: u.user._id, type: 'system' })).toBe(1);
  });

  describe('how real Stripe describes a subscription', () => {
    const mutableEnv = env as unknown as Record<string, string | undefined>;
    const raw = (userId: unknown, object: Record<string, unknown>, id = 'evt_real') => JSON.stringify({
      id, type: 'customer.subscription.updated', created: Math.floor(Date.now() / 1000),
      data: { object: { id: 'sub_real', customer: 'cus_real', status: 'active', metadata: { userId: String(userId), plan: 'premium' }, ...object } },
    });

    it('reads the billing period from the subscription items (newer API versions have no top-level current_period_end)', async () => {
      const u = await makeUser();
      const end = Math.floor(Date.now() / 1000) + 30 * 86400;
      expect((await hook(raw(u.user._id, { items: { data: [{ current_period_end: end - 100 }, { current_period_end: end }] } }))).body.handled).toBe(true);
      const sub = await Subscription.findOne({ providerSubscriptionId: 'sub_real' });
      expect(sub?.currentPeriodEnd?.getTime()).toBe(end * 1000);
    });

    it('follows the price, not the checkout metadata, when the customer switches plan in the billing portal', async () => {
      const u = await makeUser();
      const before = { f: mutableEnv.STRIPE_PRICE_FAMILY, p: mutableEnv.STRIPE_PRICE_PREMIUM };
      Object.assign(mutableEnv, { STRIPE_PRICE_FAMILY: 'price_family_live', STRIPE_PRICE_PREMIUM: 'price_premium_live' });
      try {
        // metadata still says "premium" (it was written at checkout), but the subscription now carries the family price
        const res = await hook(raw(u.user._id, { items: { data: [{ price: { id: 'price_family_live' }, current_period_end: Math.floor(Date.now() / 1000) + 86400 }] } }));
        expect(res.body).toMatchObject({ handled: true, plan: 'family' });
        expect((await User.findById(u.user._id))?.plan).toBe('family');
        expect((await Subscription.findOne({ providerSubscriptionId: 'sub_real' }))?.plan).toBe('family');
      } finally {
        Object.assign(mutableEnv, { STRIPE_PRICE_FAMILY: before.f, STRIPE_PRICE_PREMIUM: before.p });
      }
    });

    it('acknowledges but ignores a subscription whose plan cannot be determined (no 5xx, so Stripe does not retry forever)', async () => {
      const u = await makeUser();
      const body = raw(u.user._id, { metadata: { userId: String(u.user._id) }, items: { data: [{ price: { id: 'price_not_ours' } }] } });
      expect((await hook(body)).body).toMatchObject({ handled: false, reason: 'unknown_plan' });
      expect((await User.findById(u.user._id))?.plan).toBe('free');
    });

    it('accepts a header with several v1 signatures if any matches (secret rotation), and rejects it if none do', async () => {
      const u = await makeUser();
      const body = raw(u.user._id, {});
      const t = Math.floor(Date.now() / 1000);
      const v1 = (secret: string) => createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
      expect((await hook(body, `t=${t},v1=${v1('old-rolled-secret-old-rolled-secret')},v1=${v1(SECRET)}`)).status).toBe(200);
      expect((await hook(body, `t=${t},v1=${v1(SECRET)},v1=${v1('old-rolled-secret-old-rolled-secret')},v0=ignored`)).status).toBe(200);
      expect((await hook(raw(u.user._id, {}, 'evt_other'), `t=${t},v1=${v1('wrong-one-wrong-one-wrong-one')},v1=${v1('another-wrong-another-wrong')}`)).status).toBe(400);
    });
  });

  it('is idempotent for redelivered events and ignores out-of-order older ones', async () => {
    const u = await makeUser();
    const now = Math.floor(Date.now() / 1000);
    await hook(event(u.user._id, { id: 'evt_new', status: 'canceled', type: 'customer.subscription.updated', created: now }));
    expect((await hook(event(u.user._id, { id: 'evt_new', status: 'canceled', type: 'customer.subscription.updated', created: now }))).body.reason).toBe('duplicate');
    const stale = await hook(event(u.user._id, { id: 'evt_old', status: 'active', created: now - 500 }));
    expect(stale.body.reason).toBe('stale');
    expect((await User.findById(u.user._id))?.plan).toBe('free');
    expect(await Subscription.countDocuments()).toBe(1);
  });

  it('handles lifecycle: past_due keeps access (grace), deletion downgrades, unknown users/types are acknowledged', async () => {
    const u = await makeUser();
    const now = Math.floor(Date.now() / 1000);
    await hook(event(u.user._id, { id: 'e1', created: now - 30 }));
    await hook(event(u.user._id, { id: 'e2', status: 'past_due', type: 'customer.subscription.updated', created: now - 20 }));
    expect((await User.findById(u.user._id))?.plan).toBe('premium');
    expect((await Subscription.findOne())?.status).toBe('past_due');
    await hook(event(u.user._id, { id: 'e3', type: 'customer.subscription.deleted', created: now - 10 }));
    expect((await User.findById(u.user._id))?.plan).toBe('free');
    expect((await hook(event('64b7f0f0f0f0f0f0f0f0f0f0', { id: 'e4' }))).body.reason).toBe('unknown_user');
    const other = JSON.stringify({ type: 'invoice.paid' });
    expect((await hook(other)).body.reason).toBe('ignored_type');
    expect((await hook(JSON.stringify({ type: 'customer.subscription.created', id: 'x' }))).status).toBe(400);
  });

  it('admin grants time-boxed plans which expire via maintenance', async () => {
    const admin = await makeUser('admin'); const u = await makeUser();
    expect((await request(app).post(`/api/v1/admin/users/${u.user._id}/plan`).set(u.auth).send({ plan: 'premium' })).status).toBe(403);
    await request(app).post(`/api/v1/admin/users/${u.user._id}/plan`).set(admin.auth).send({ plan: 'student', days: 10 }).expect(200);
    expect((await User.findById(u.user._id))?.plan).toBe('student');
    expect(await AuditLog.countDocuments({ action: 'subscription.grant' })).toBe(1);
    expect((await runMaintenance(new Date(Date.now() + 11 * 86_400_000))).expired).toBe(1);
    expect((await User.findById(u.user._id))?.plan).toBe('free');
  });

  it('lists plans', async () => {
    const { auth } = await makeUser();
    const r = await request(app).get('/api/v1/subscriptions/plans').set(auth);
    expect(r.body.data.map((p: { id: string }) => p.id)).toEqual(['free', 'premium', 'family', 'student']);
  });
});

describe('admin operations', () => {
  it('blocks non-admins from every admin route', async () => {
    const { auth } = await makeUser('artist');
    for (const p of ['/analytics', '/users', '/reports', '/audit-logs', '/subscriptions']) expect((await request(app).get(`/api/v1/admin${p}`).set(auth)).status, p).toBe(403);
  });

  it('suspends a user: revokes their sessions, blocks streaming, and audits before/after; cannot self-modify', async () => {
    const admin = await makeUser('admin'); const u = await makeUser();
    const { refreshToken } = await tokenService.createSession(String(u.user._id), { rememberMe: false });
    const r = await request(app).patch(`/api/v1/admin/users/${u.user._id}`).set(admin.auth).send({ status: 'suspended' });
    expect(r.body.data.status).toBe('suspended');
    expect(await RefreshToken.countDocuments({ userId: u.user._id, revokedAt: null })).toBe(0);
    expect((await request(app).post('/api/v1/auth/refresh').send({ refreshToken })).status).toBe(401);
    const log = await AuditLog.findOne({ action: 'user.update' });
    expect(log?.before).toMatchObject({ status: 'active' });
    expect(log?.after).toMatchObject({ status: 'suspended' });
    expect((await request(app).patch(`/api/v1/admin/users/${admin.user._id}`).set(admin.auth).send({ role: 'user' })).status).toBe(403);
    expect((await request(app).patch(`/api/v1/admin/users/${u.user._id}`).set(admin.auth).send({ role: 'artist' })).status).toBe(400); // no artist profile
    expect((await request(app).patch(`/api/v1/admin/users/${u.user._id}`).set(admin.auth).send({})).status).toBe(400);
  });

  it('lists/searches users with pagination and without leaking secrets', async () => {
    const admin = await makeUser('admin');
    for (let i = 0; i < 4; i++) await makeUser('user', { displayName: `Findme ${i}` });
    const p1 = await request(app).get('/api/v1/admin/users?q=findme&limit=3').set(admin.auth);
    expect(p1.body.data).toHaveLength(3);
    const p2 = await request(app).get(`/api/v1/admin/users?q=findme&limit=3&cursor=${p1.body.meta.nextCursor}`).set(admin.auth);
    expect(p2.body.data).toHaveLength(1);
    expect(JSON.stringify(p1.body)).not.toMatch(/firebaseUid|refresh/);
  });

  it('handles reports end to end: dedupe, resolve with takedown, no double handling', async () => {
    const cat = await makeCatalog(); const song = await makeSong(cat.artist._id);
    const admin = await makeUser('admin'); const a = await makeUser(); const b = await makeUser();
    const report = (u: typeof a) => request(app).post('/api/v1/reports').set(u.auth).send({ targetType: 'song', targetId: String(song._id), reason: 'copyright' });
    const first = await report(a);
    expect(first.status).toBe(201);
    expect((await report(a)).status).toBe(409);
    await report(b);
    const list = await request(app).get('/api/v1/admin/reports?status=open').set(admin.auth);
    expect(list.body.data).toHaveLength(2);
    await request(app).patch(`/api/v1/admin/reports/${first.body.data.id}`).set(admin.auth).send({ status: 'resolved', resolution: 'Removed', removeContent: true }).expect(200);
    expect((await Song.findById(song._id))?.status).toBe('removed');
    expect((await request(app).patch(`/api/v1/admin/reports/${first.body.data.id}`).set(admin.auth).send({ status: 'dismissed' })).status).toBe(409);
    expect((await Report.findById(first.body.data.id))?.resolvedBy?.toString()).toBe(String(admin.user._id));
    expect((await request(app).post('/api/v1/reports').set(a.auth).send({ targetType: 'song', targetId: 'bad', reason: 'spam' })).status).toBe(400);
  });

  it('serves platform analytics from real data', async () => {
    const cat = await makeCatalog(); const s1 = await makeSong(cat.artist._id, { title: 'Hit' }); await makeSong(cat.artist._id, { status: 'pending' });
    const admin = await makeUser('admin'); const u1 = await makeUser(); const u2 = await makeUser('user', { plan: 'premium' });
    for (const u of [u1, u2]) await ListeningHistory.create({ userId: u.user._id, songId: s1._id, artistId: cat.artist._id, genreIds: [], listenedSec: 60, counted: true });
    const r = await request(app).get('/api/v1/admin/analytics?days=7').set(admin.auth);
    expect(r.body.data).toMatchObject({ windowDays: 7, activeListeners24h: 2, moderation: { pendingSongs: 1, openReports: 0 } });
    expect(r.body.data.totals.songsByStatus).toEqual({ approved: 1, pending: 1 });
    expect(r.body.data.totals.activeUsersByPlan).toMatchObject({ free: 2, premium: 1 });
    expect(r.body.data.topSongs[0]).toMatchObject({ title: 'Hit', plays: 2 });
    expect(r.body.data.playsPerDay[0]).toMatchObject({ plays: 2, listeners: 2 });
    expect((await request(app).get('/api/v1/admin/analytics?days=9999').set(admin.auth)).status).toBe(400);
  });

  it('exposes audit logs and subscriptions to admins', async () => {
    const admin = await makeUser('admin'); const u = await makeUser();
    await request(app).post(`/api/v1/admin/users/${u.user._id}/plan`).set(admin.auth).send({ plan: 'premium', days: 5 });
    const logs = await request(app).get('/api/v1/admin/audit-logs?action=subscription.grant').set(admin.auth);
    expect(logs.body.data[0]).toMatchObject({ action: 'subscription.grant', actor: { id: String(admin.user._id) } });
    expect((await request(app).get('/api/v1/admin/subscriptions').set(admin.auth)).body.data[0]).toMatchObject({ plan: 'premium', status: 'active' });
  });
});

describe('artist dashboard & maintenance', () => {
  it('shows only the caller\'s own artist analytics; non-artists are refused', async () => {
    const cat = await makeCatalog(); const song = await makeSong(cat.artist._id, { title: 'Mine' });
    const other = await Artist.create({ name: 'Other', slug: 'other' }); const otherSong = await makeSong(other._id);
    const owner = await makeUser('artist', { artistId: cat.artist._id }); const fan = await makeUser();
    for (const [s, a] of [[song, cat.artist], [song, cat.artist], [otherSong, other]] as const) await ListeningHistory.create({ userId: fan.user._id, songId: s._id, artistId: a._id, genreIds: [], listenedSec: 60, counted: true });
    const r = await request(app).get('/api/v1/artist-dashboard/analytics').set(owner.auth);
    expect(r.body.data).toMatchObject({ totalPlays: 2, uniqueListeners: 1, artist: { name: 'Test Artist' } });
    expect(r.body.data.topSongs.map((s: { title: string }) => s.title)).toEqual(['Mine']);
    expect((await request(app).get('/api/v1/artist-dashboard/analytics').set(fan.auth)).status).toBe(403);
    const orphan = await makeUser('artist');
    expect((await request(app).get('/api/v1/artist-dashboard/analytics').set(orphan.auth)).status).toBe(403);
  });

  it('maintenance recomputes monthly listeners from real plays', async () => {
    const cat = await makeCatalog(); const s = await makeSong(cat.artist._id);
    for (let i = 0; i < 3; i++) { const u = await makeUser(); await ListeningHistory.create({ userId: u.user._id, songId: s._id, artistId: cat.artist._id, genreIds: [], listenedSec: 60, counted: true }); }
    await runMaintenance();
    expect((await Artist.findById(cat.artist._id))?.monthlyListeners).toBe(3);
  });

  it('genre list is cached and invalidated when an admin adds a genre', async () => {
    const admin = await makeUser('admin');
    expect((await request(app).get('/api/v1/genres').set(admin.auth)).body.data).toHaveLength(0);
    await request(app).post('/api/v1/admin/genres').set(admin.auth).send({ name: 'Jazz' }).expect(201);
    expect((await request(app).get('/api/v1/genres').set(admin.auth)).body.data.map((g: { name: string }) => g.name)).toEqual(['Jazz']);
  });
});
