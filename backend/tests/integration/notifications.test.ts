import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { drain, enqueue, runOne } from '../../src/jobs/queue.js';
import { Device, Job, Notification } from '../../src/models/index.js';
import { notify } from '../../src/services/notification.service.js';
import { setMailer } from '../../src/services/mailer.service.js';
import { setPushProvider } from '../../src/services/push.service.js';
import { clearTestDb, startTestDb, stopTestDb } from '../helpers/db.js';
import { makeCatalog, makeSong, makeUser } from '../helpers/catalog.js';
import { OutboxMailer } from '../helpers/fakes.js';
import { FakePush } from '../helpers/fakes2.js';

const app = createApp();
const push = new FakePush();
const mail = new OutboxMailer();
beforeAll(async () => { await startTestDb(); setPushProvider(push); setMailer(mail); });
afterAll(stopTestDb);
beforeEach(async () => { await clearTestDb(); push.sent.length = 0; push.invalid = []; push.configured = true; mail.sent.length = 0; });

const input = (userId: unknown, extra: object = {}) => ({ userId: String(userId), type: 'follower' as const, title: 'Hi', idempotencyKey: 'k1', ...extra });
const FCM = 'f'.repeat(40);
const registerToken = (u: { auth: Record<string, string> }, deviceId = 'device-0001', token = FCM) =>
  request(app).put('/api/v1/notifications/devices').set(u.auth).send({ deviceId, platform: 'android', fcmToken: token });

describe('notification delivery', () => {
  it('creates once per idempotency key and enqueues exactly one push', async () => {
    const u = await makeUser();
    expect(await notify(input(u.user._id))).toBe('sent');
    expect(await notify(input(u.user._id))).toBe('duplicate');
    expect(await Notification.countDocuments()).toBe(1);
    expect(await Job.countDocuments({ type: 'push' })).toBe(1);
  });

  it('respects per-type and master preferences, but never suppresses security alerts', async () => {
    const u = await makeUser('user', { notificationPrefs: { follower: false, push: false, email: false } });
    expect(await notify(input(u.user._id))).toBe('suppressed');
    expect(await notify(input(u.user._id, { type: 'security', idempotencyKey: 's1' }))).toBe('sent');
    expect(await Job.countDocuments({ type: 'push' })).toBe(0); // push disabled
    expect(await Job.countDocuments({ type: 'email' })).toBe(0); // email disabled
  });

  it('sends push to registered devices, prunes dead tokens, and marks work done', async () => {
    const u = await makeUser();
    await registerToken(u, 'device-0001', FCM);
    await registerToken(u, 'device-0002', 'g'.repeat(40));
    push.invalid = ['g'.repeat(40)];
    await notify(input(u.user._id));
    await drain();
    expect(push.sent).toHaveLength(1);
    expect(push.sent[0]!.tokens.sort()).toEqual([FCM, 'g'.repeat(40)].sort());
    expect(push.sent[0]!.data).toMatchObject({ type: 'follower' });
    expect(await Device.findOne({ deviceId: 'device-0002' }).select('+fcmToken').then((d) => d?.fcmToken)).toBeUndefined();
    expect((await Job.findOne({ type: 'push' }))?.status).toBe('done');
  });

  it('marks push as skipped (not done) when FCM is not configured or no device exists', async () => {
    const u = await makeUser();
    push.configured = false;
    await notify(input(u.user._id));
    await drain();
    expect((await Job.findOne({ type: 'push' }))?.status).toBe('skipped');
    expect(push.sent).toHaveLength(0);
  });

  it('emails security alerts through the queue; follower notices stay in-app/push only', async () => {
    const u = await makeUser();
    await notify(input(u.user._id));
    await notify(input(u.user._id, { type: 'security', idempotencyKey: 's1', title: 'New device' }));
    await drain();
    expect(mail.sent.map((m) => m.subject)).toEqual(['New device']);
  });

  it('a device token belongs to one account at a time', async () => {
    const a = await makeUser(); const b = await makeUser();
    await registerToken(a, 'device-0001', FCM);
    await registerToken(b, 'device-0009', FCM);
    expect(await Device.countDocuments({ fcmToken: FCM })).toBe(1);
    expect(await Device.findOne({ userId: a.user._id }).select('+fcmToken').then((d) => d?.fcmToken)).toBeUndefined();
  });
});

describe('job queue', () => {
  it('retries failures with backoff, then marks failed after max attempts', async () => {
    mail.send = async () => false;
    await enqueue('email', { to: 'a@b.c', subject: 's', text: 't', html: 'h' });
    let now = new Date();
    for (let i = 0; i < 5; i++) {
      expect(await runOne(now)).toBe(true);
      expect(await runOne(now)).toBe(false); // backoff: not due again immediately
      now = new Date(now.getTime() + 2 * 3_600_000);
    }
    const job = await Job.findOne();
    expect(job).toMatchObject({ status: 'failed', attempts: 5 });
    expect(job?.lastError).toMatch(/SMTP/);
    mail.send = async (m) => { mail.sent.push(m); return true; };
  });

  it('dedupes jobs by key and never lets two workers claim the same job', async () => {
    expect(await enqueue('email', { to: 'a@b.c', subject: 'x', text: 't', html: 'h' }, { dedupeKey: 'd1' })).toBe(true);
    expect(await enqueue('email', { to: 'a@b.c', subject: 'x', text: 't', html: 'h' }, { dedupeKey: 'd1' })).toBe(false);
    const claims = await Promise.all([runOne(), runOne(), runOne()]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    expect(mail.sent).toHaveLength(1);
  });

  it('reclaims jobs stuck in "processing" after a worker crash', async () => {
    await Job.create({ type: 'email', payload: { to: 'a@b.c', subject: 'crash', text: 't', html: 'h' }, status: 'processing', lockedAt: new Date(Date.now() - 10 * 60_000), attempts: 1 });
    expect(await runOne()).toBe(true);
    expect(mail.sent.map((m) => m.subject)).toEqual(['crash']);
  });
});

describe('notification API', () => {
  it('lists, counts unread, marks read, read-all; scoped to the owner', async () => {
    const u = await makeUser(); const other = await makeUser();
    for (let i = 0; i < 3; i++) await notify(input(u.user._id, { idempotencyKey: `k${i}`, title: `T${i}` }));
    await notify(input(other.user._id));
    const list = await request(app).get('/api/v1/notifications?limit=2').set(u.auth);
    expect(list.body.data.map((n: { title: string }) => n.title)).toEqual(['T2', 'T1']);
    expect(list.body.meta.nextCursor).toBeTruthy();
    expect((await request(app).get('/api/v1/notifications/unread-count').set(u.auth)).body.data.unread).toBe(3);
    const first = list.body.data[0].id as string;
    await request(app).patch(`/api/v1/notifications/${first}/read`).set(u.auth).expect(200);
    const otherId = String((await Notification.findOne({ userId: other.user._id }))!._id);
    expect((await request(app).patch(`/api/v1/notifications/${otherId}/read`).set(u.auth)).status).toBe(404);
    expect((await request(app).get('/api/v1/notifications?unread=true').set(u.auth)).body.data).toHaveLength(2);
    await request(app).patch('/api/v1/notifications/read-all').set(u.auth).expect(200);
    expect((await request(app).get('/api/v1/notifications/unread-count').set(u.auth)).body.data.unread).toBe(0);
  });

  it('gets and patches preferences (strict keys only)', async () => {
    const u = await makeUser();
    const patch = await request(app).patch('/api/v1/notifications/preferences').set(u.auth).send({ follower: false });
    expect(patch.body.data).toMatchObject({ follower: false, push: true });
    expect((await request(app).patch('/api/v1/notifications/preferences').set(u.auth).send({ role: 'admin' })).status).toBe(400);
    expect((await request(app).patch('/api/v1/notifications/preferences').set(u.auth).send({})).status).toBe(400);
    expect((await request(app).get('/api/v1/notifications/preferences').set(u.auth)).body.data.follower).toBe(false);
  });

  it('collaboration invites notify (and email) the invitee once', async () => {
    const owner = await makeUser(); const guest = await makeUser();
    const pl = await request(app).post('/api/v1/playlists').set(owner.auth).send({ name: 'Shared' });
    const body = { userId: String(guest.user._id), permission: 'edit' };
    await request(app).post(`/api/v1/playlists/${pl.body.data.id}/collaborators`).set(owner.auth).send(body).expect(201);
    await request(app).post(`/api/v1/playlists/${pl.body.data.id}/collaborators`).set(owner.auth).send(body).expect(201);
    expect(await Notification.countDocuments({ userId: guest.user._id, type: 'collaboration' })).toBe(1);
    await drain();
    expect(mail.sent.some((m) => m.subject === 'Playlist invitation')).toBe(true);
  });

  it('new releases fan out to artist followers once, and honour their preferences', async () => {
    const cat = await makeCatalog();
    const admin = await makeUser('admin');
    const fan = await makeUser(); const muted = await makeUser('user', { notificationPrefs: { newRelease: false } });
    for (const f of [fan, muted]) await request(app).post(`/api/v1/artists/${cat.artist._id}/follow`).set(f.auth);
    const song = await makeSong(cat.artist._id, { status: 'pending', title: 'Fresh Drop' });
    await request(app).patch(`/api/v1/admin/songs/${song._id}`).set(admin.auth).send({ status: 'approved' }).expect(200);
    await drain();
    expect(await Notification.countDocuments({ userId: fan.user._id, type: 'new_release' })).toBe(1);
    expect(await Notification.countDocuments({ userId: muted.user._id })).toBe(0);
    // re-approving does not re-notify
    await request(app).patch(`/api/v1/admin/songs/${song._id}`).set(admin.auth).send({ status: 'pending' });
    await request(app).patch(`/api/v1/admin/songs/${song._id}`).set(admin.auth).send({ status: 'approved' });
    await drain();
    expect(await Notification.countDocuments({ userId: fan.user._id, type: 'new_release' })).toBe(1);
  });
});
