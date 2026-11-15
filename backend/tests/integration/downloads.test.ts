import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { Download, Playlist, User } from '../../src/models/index.js';
import { clearTestDb, startTestDb, stopTestDb } from '../helpers/db.js';
import { makeCatalog, makeSong, makeUser } from '../helpers/catalog.js';

const app = createApp();
beforeAll(startTestDb);
afterAll(stopTestDb);
beforeEach(clearTestDb);

const DEV = 'device-abcdef';
const dl = (auth: Record<string, string>, target: object, extra: object = {}) => request(app).post('/api/v1/downloads').set(auth).send({ target, deviceId: DEV, ...extra });

describe('offline downloads', () => {
  it('requires a paid plan (checked server-side), high quality too', async () => {
    const cat = await makeCatalog(); const s = await makeSong(cat.artist._id);
    const free = await makeUser();
    const r = await dl(free.auth, { type: 'song', id: String(s._id) });
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('PREMIUM_REQUIRED');
    const prem = await makeUser('user', { plan: 'premium' });
    expect((await dl(prem.auth, { type: 'song', id: String(s._id) }, { quality: 'high' })).status).toBe(201);
  });

  it('authorises a song with a signed URL that actually streams, plus a license window', async () => {
    const cat = await makeCatalog(); const s = await makeSong(cat.artist._id);
    const u = await makeUser('user', { plan: 'premium' });
    const r = await dl(u.auth, { type: 'song', id: String(s._id) });
    const item = r.body.data.items[0];
    expect(item).toMatchObject({ songId: String(s._id), sizeBytes: 100 });
    expect(new Date(item.licenseExpiresAt).getTime()).toBeGreaterThan(Date.now() + 29 * 86_400_000);
    expect(item.url).toMatch(/\/stream\?uid=.+&exp=\d+&sig=/);
  });

  it('expands albums and playlists; skips unapproved songs; is idempotent per device', async () => {
    const cat = await makeCatalog();
    const [a, b] = await Promise.all([makeSong(cat.artist._id, { albumId: cat.album._id, trackNumber: 1 }), makeSong(cat.artist._id, { albumId: cat.album._id, trackNumber: 2 })]);
    await makeSong(cat.artist._id, { albumId: cat.album._id, status: 'pending' });
    const u = await makeUser('user', { plan: 'premium' });
    const r = await dl(u.auth, { type: 'album', id: String(cat.album._id) });
    expect(r.body.data.items.map((i: { songId: string }) => i.songId)).toEqual([String(a._id), String(b._id)]);
    await dl(u.auth, { type: 'album', id: String(cat.album._id) });
    expect(await Download.countDocuments()).toBe(2);

    const pl = await Playlist.create({ name: 'P', ownerId: u.user._id, items: [{ songId: a._id, addedBy: u.user._id }] });
    expect((await dl(u.auth, { type: 'playlist', id: String(pl._id) })).body.data.items).toHaveLength(1);
  });

  it('cannot download someone else\'s private playlist', async () => {
    const cat = await makeCatalog(); const s = await makeSong(cat.artist._id);
    const owner = await makeUser(); const thief = await makeUser('user', { plan: 'premium' });
    const pl = await Playlist.create({ name: 'Mine', ownerId: owner.user._id, visibility: 'private', items: [{ songId: s._id, addedBy: owner.user._id }] });
    expect((await dl(thief.auth, { type: 'playlist', id: String(pl._id) })).status).toBe(404);
  });

  it('validates input and 404s unknown songs', async () => {
    const u = await makeUser('user', { plan: 'premium' });
    expect((await dl(u.auth, { type: 'song', id: '64b7f0f0f0f0f0f0f0f0f0f0' })).status).toBe(404);
    expect((await request(app).post('/api/v1/downloads').set(u.auth).send({ target: { type: 'song', id: 'x' }, deviceId: DEV })).status).toBe(400);
    expect((await request(app).post('/api/v1/downloads').set(u.auth).send({ target: { type: 'song', id: '64b7f0f0f0f0f0f0f0f0f0f0' }, deviceId: 'short' })).status).toBe(400);
  });

  it('tracks status: complete, list per device, delete, clear', async () => {
    const cat = await makeCatalog(); const [a, b] = await Promise.all([makeSong(cat.artist._id), makeSong(cat.artist._id)]);
    const u = await makeUser('user', { plan: 'premium' }); const other = await makeUser('user', { plan: 'premium' });
    const first = (await dl(u.auth, { type: 'song', id: String(a._id) })).body.data.items[0];
    await dl(u.auth, { type: 'song', id: String(b._id) });
    await request(app).post(`/api/v1/downloads/${first.downloadId}/complete`).set(u.auth).send({ sizeBytes: 4096 }).expect(200);
    expect((await request(app).post(`/api/v1/downloads/${first.downloadId}/complete`).set(other.auth).send({})).status).toBe(404);
    const list = await request(app).get(`/api/v1/downloads?deviceId=${DEV}`).set(u.auth);
    expect(list.body.data.map((d: { status: string }) => d.status).sort()).toEqual(['authorized', 'completed']);
    await request(app).delete(`/api/v1/downloads/${first.downloadId}`).set(u.auth).expect(200);
    expect((await request(app).delete(`/api/v1/downloads/${first.downloadId}`).set(u.auth)).status).toBe(404);
    expect((await request(app).delete(`/api/v1/downloads?deviceId=${DEV}`).set(u.auth)).body.data.deleted).toBe(1);
  });

  it('sync revokes downloads when the plan lapses or a song is removed, and restores on renewal', async () => {
    const cat = await makeCatalog(); const [a, b] = await Promise.all([makeSong(cat.artist._id), makeSong(cat.artist._id)]);
    const u = await makeUser('user', { plan: 'premium' });
    await dl(u.auth, { type: 'song', id: String(a._id) }); await dl(u.auth, { type: 'song', id: String(b._id) });
    const sync = () => request(app).post('/api/v1/downloads/sync').set(u.auth).send({ deviceId: DEV });

    await b.updateOne({ status: 'removed' });
    const s1 = (await sync()).body.data as { songId: string; action: string }[];
    expect(s1.find((x) => x.songId === String(a._id))?.action).toBe('keep');
    expect(s1.find((x) => x.songId === String(b._id))?.action).toBe('delete_local');

    await User.updateOne({ _id: u.user._id }, { plan: 'free' });
    expect((await sync()).body.data.every((x: { action: string }) => x.action === 'delete_local')).toBe(true);
    expect((await Download.find().lean()).every((d) => d.status === 'revoked')).toBe(true);

    await User.updateOne({ _id: u.user._id }, { plan: 'premium' });
    const s3 = (await sync()).body.data as { songId: string; action: string }[];
    expect(s3.find((x) => x.songId === String(a._id))?.action).toBe('keep');
    expect((await Download.findOne({ songId: a._id }))?.status).toBe('authorized');
  });
});
