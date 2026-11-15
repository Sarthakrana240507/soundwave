import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { Notification, User } from '../../src/models/index.js';
import { clearTestDb, startTestDb, stopTestDb } from '../helpers/db.js';
import { makeCatalog, makeSong, makeUser } from '../helpers/catalog.js';

const app = createApp();
beforeAll(startTestDb);
afterAll(stopTestDb);
beforeEach(clearTestDb);

const follow = (auth: Record<string, string>, id: unknown) => request(app).post(`/api/v1/users/${id}/follow`).set(auth);
const play = (auth: Record<string, string>, songId: unknown) => request(app).post('/api/v1/history').set(auth).send({ songId: String(songId), listenedSec: 60 });

describe('following users', () => {
  it('follows idempotently with exact counters; cannot follow self/unknown/suspended', async () => {
    const a = await makeUser(); const b = await makeUser();
    await follow(a.auth, b.user._id).expect(200);
    expect((await follow(a.auth, b.user._id)).body.data.changed).toBe(false);
    expect(await User.findById(b.user._id).then((u) => [u?.followerCount, ])).toEqual([1]);
    expect((await User.findById(a.user._id))?.followingCount).toBe(1);
    expect((await follow(a.auth, a.user._id)).status).toBe(400);
    expect((await follow(a.auth, '64b7f0f0f0f0f0f0f0f0f0f0')).status).toBe(404);
    const banned = await makeUser('user', { status: 'suspended' });
    expect((await follow(a.auth, banned.user._id)).status).toBe(404);
    await request(app).delete(`/api/v1/users/${b.user._id}/follow`).set(a.auth).expect(200);
    await request(app).delete(`/api/v1/users/${b.user._id}/follow`).set(a.auth).expect(200);
    expect((await User.findById(b.user._id))?.followerCount).toBe(0);
  });

  it('notifies the followed user exactly once, even when re-followed', async () => {
    const a = await makeUser(); const b = await makeUser();
    await follow(a.auth, b.user._id);
    await request(app).delete(`/api/v1/users/${b.user._id}/follow`).set(a.auth);
    await follow(a.auth, b.user._id);
    expect(await Notification.countDocuments({ userId: b.user._id, type: 'follower' })).toBe(1);
  });

  it('public profile hides details of private profiles from non-followers', async () => {
    const viewer = await makeUser();
    const priv = await makeUser('user', { privacy: { privateProfile: true }, bio: 'secret bio' });
    const locked = await request(app).get(`/api/v1/users/${priv.user._id}`).set(viewer.auth);
    expect(locked.body.data).toMatchObject({ locked: true });
    expect(locked.body.data.bio).toBeUndefined();
    expect(JSON.stringify(locked.body)).not.toMatch(/email|firebaseUid/);
    await follow(viewer.auth, priv.user._id);
    expect((await request(app).get(`/api/v1/users/${priv.user._id}`).set(viewer.auth)).body.data).toMatchObject({ locked: false, bio: 'secret bio', isFollowing: true });
    expect((await request(app).get('/api/v1/users/me').set(viewer.auth)).body.data.email).toBeTruthy(); // /me still resolves, not treated as an id
  });
});

describe('activity & feed', () => {
  it('feed shows friends\' plays; respects hideListeningActivity and follow graph', async () => {
    const cat = await makeCatalog();
    const song = await makeSong(cat.artist._id, { title: 'Friend Song' });
    const me = await makeUser(); const open = await makeUser(); const hidden = await makeUser('user', { privacy: { hideListeningActivity: true } }); const stranger = await makeUser();
    await follow(me.auth, open.user._id); await follow(me.auth, hidden.user._id);
    await play(open.auth, song._id); await play(hidden.auth, song._id); await play(stranger.auth, song._id);

    const feed = await request(app).get('/api/v1/social/feed').set(me.auth);
    const entries = feed.body.data as { type: string; user: { id: string }; target: { title: string; subtitle: string } }[];
    const plays = entries.filter((e) => e.type === 'played');
    expect(plays.map((e) => e.user.id)).toEqual([String(open.user._id)]);
    expect(plays[0]!.target).toMatchObject({ title: 'Friend Song', subtitle: 'Test Artist' });
    expect(entries.filter((e) => e.type === 'followed')).toHaveLength(0); // my own follows aren't in my feed
  });

  it('privacy flag applies retroactively at read time', async () => {
    const cat = await makeCatalog();
    const song = await makeSong(cat.artist._id);
    const me = await makeUser(); const friend = await makeUser();
    await follow(me.auth, friend.user._id);
    await play(friend.auth, song._id);
    expect((await request(app).get('/api/v1/social/feed').set(me.auth)).body.data).toHaveLength(1);
    await request(app).patch('/api/v1/users/me').set(friend.auth).send({ privacy: { hideListeningActivity: true } }).expect(200);
    expect((await request(app).get('/api/v1/social/feed').set(me.auth)).body.data).toHaveLength(0);
    expect((await request(app).get(`/api/v1/users/${friend.user._id}/activity`).set(me.auth)).body.data).toHaveLength(0);
    expect((await request(app).get(`/api/v1/users/${friend.user._id}/activity`).set(friend.auth)).body.data).toHaveLength(1); // own activity always visible
  });

  it('user activity is empty for private profiles until followed; feed paginates', async () => {
    const cat = await makeCatalog();
    const songs = await Promise.all([1, 2, 3].map(async () => makeSong(cat.artist._id)));
    const me = await makeUser(); const friend = await makeUser('user', { privacy: { privateProfile: true } });
    for (const s of songs) await play(friend.auth, s._id).then(() => new Promise((r) => setTimeout(r, 2)));
    expect((await request(app).get(`/api/v1/users/${friend.user._id}/activity`).set(me.auth)).body.data).toHaveLength(0);
    await follow(me.auth, friend.user._id);
    const p1 = await request(app).get('/api/v1/social/feed?limit=2').set(me.auth);
    expect(p1.body.data).toHaveLength(2);
    const p2 = await request(app).get(`/api/v1/social/feed?limit=2&cursor=${p1.body.meta.nextCursor}`).set(me.auth);
    expect(p2.body.data).toHaveLength(1);
  });

  it('public playlists of a user are listed; private ones never', async () => {
    const owner = await makeUser(); const viewer = await makeUser();
    await request(app).post('/api/v1/playlists').set(owner.auth).send({ name: 'Open', visibility: 'public' });
    await request(app).post('/api/v1/playlists').set(owner.auth).send({ name: 'Closed', visibility: 'private' });
    const res = await request(app).get(`/api/v1/users/${owner.user._id}/playlists`).set(viewer.auth);
    expect(res.body.data.map((p: { name: string }) => p.name)).toEqual(['Open']);
  });

  it('share links exist only for approved content', async () => {
    const cat = await makeCatalog();
    const ok = await makeSong(cat.artist._id); const pending = await makeSong(cat.artist._id, { status: 'pending' });
    const { auth } = await makeUser();
    expect((await request(app).get(`/api/v1/songs/${ok._id}/share`).set(auth)).body.data.url).toMatch(new RegExp(`/song/${ok._id}$`));
    expect((await request(app).get(`/api/v1/songs/${pending._id}/share`).set(auth)).status).toBe(404);
    expect((await request(app).get(`/api/v1/albums/${cat.album._id}/share`).set(auth)).status).toBe(200);
  });
});
