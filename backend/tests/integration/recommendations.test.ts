import request from 'supertest';
import type { Types } from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { ActivityEvent, Artist, Genre, Like, ListeningHistory } from '../../src/models/index.js';
import { clearTestDb, startTestDb, stopTestDb } from '../helpers/db.js';
import { makeSong, makeUser } from '../helpers/catalog.js';

const app = createApp();
beforeAll(startTestDb);
afterAll(stopTestDb);
beforeEach(clearTestDb);

async function catalog() {
  const [rock, jazz] = await Promise.all([Genre.create({ name: 'Rock', slug: 'rock' }), Genre.create({ name: 'Jazz', slug: 'jazz' })]);
  const [band, trio] = await Promise.all([Artist.create({ name: 'The Band', slug: 'band' }), Artist.create({ name: 'The Trio', slug: 'trio' })]);
  const rockSongs = await Promise.all([1, 2, 3, 4, 5, 6].map((i) => makeSong(band._id, { title: `Rock ${i}`, genreIds: [rock._id], playCount: 10 })));
  const jazzSongs = await Promise.all([1, 2, 3, 4, 5, 6].map((i) => makeSong(trio._id, { title: `Jazz ${i}`, genreIds: [jazz._id], playCount: 10 })));
  return { rock, jazz, band, trio, rockSongs, jazzSongs };
}
const listen = (userId: Types.ObjectId, song: { _id: Types.ObjectId; artistId: Types.ObjectId; genreIds: Types.ObjectId[] }, o: Record<string, unknown> = {}) =>
  ListeningHistory.create({ userId, songId: song._id, artistId: song.artistId, genreIds: song.genreIds, listenedSec: 200, completed: true, playedAt: new Date(Date.now() - 3 * 86_400_000), ...o });
const recs = (auth: Record<string, string>, qs = '') => request(app).get(`/api/v1/recommendations${qs}`).set(auth);

describe('recommendations', () => {
  it('requires auth', async () => {
    expect((await request(app).get('/api/v1/recommendations')).status).toBe(401);
  });

  it('cold start: new user gets popular/new content with an explanation and no personal strategy', async () => {
    const c = await catalog();
    await c.rockSongs[0]!.updateOne({ playCount: 999 });
    const { auth } = await makeUser();
    const res = await recs(auth);
    expect(res.status).toBe(200);
    expect(res.body.data.strategy).toBe('cold_start_popular');
    expect(res.body.data.items[0].song.id).toBe(String(c.rockSongs[0]!._id));
    expect(res.body.data.items.every((i: { reasons: string[] }) => i.reasons.length > 0)).toBe(true);
  });

  it('personalises from listening history and explains why', async () => {
    const c = await catalog();
    const u = await makeUser();
    for (const s of c.rockSongs.slice(0, 3)) await listen(u.user._id, s);
    const res = await recs(u.auth, '?limit=6');
    expect(res.body.data.strategy).toBe('content_based');
    const items = res.body.data.items as { song: { genreIds: string[]; id: string }; reasons: string[] }[];
    expect(items[0]!.song.genreIds).toContain(String(c.rock._id));
    expect(items[0]!.reasons.join(' ')).toMatch(/Rock|The Band/);
    // taste-matching songs take the top ranks; the rest of the list is capped to 3 per artist for diversity
    expect(items.slice(0, 3).every((i) => i.song.genreIds.includes(String(c.rock._id)))).toBe(true);
  });

  it('keeps results diverse: at most 3 songs per artist', async () => {
    const c = await catalog();
    const u = await makeUser();
    for (const s of c.rockSongs.slice(0, 3)) await listen(u.user._id, s);
    const items = (await recs(u.auth, '?limit=10')).body.data.items as { song: { artist: { id: string } } }[];
    const per = new Map<string, number>();
    items.forEach((i) => per.set(i.song.artist.id, (per.get(i.song.artist.id) ?? 0) + 1));
    expect(Math.max(...per.values())).toBeLessThanOrEqual(3);
  });

  it('records impressions; feedback "dislike" removes the song and "like" adds to the library', async () => {
    const c = await catalog();
    const u = await makeUser();
    for (const s of c.rockSongs.slice(0, 3)) await listen(u.user._id, s);
    const first = (await recs(u.auth)).body.data.items as { song: { id: string } }[];
    expect(await ActivityEvent.countDocuments({ type: 'recommendation_impression', userId: u.user._id })).toBe(first.length);

    const victim = first[0]!.song.id;
    await request(app).post('/api/v1/recommendations/feedback').set(u.auth).send({ songId: victim, action: 'dislike' }).expect(200);
    const after = (await recs(u.auth)).body.data.items as { song: { id: string } }[];
    expect(after.map((i) => i.song.id)).not.toContain(victim);

    const fav = after[0]!.song.id;
    await request(app).post('/api/v1/recommendations/feedback').set(u.auth).send({ songId: fav, action: 'like' }).expect(200);
    expect(await Like.countDocuments({ userId: u.user._id, targetId: fav })).toBe(1);
    expect((await request(app).post('/api/v1/recommendations/feedback').set(u.auth).send({ songId: '64b7f0f0f0f0f0f0f0f0f0f0', action: 'like' })).status).toBe(404);
    expect((await request(app).post('/api/v1/recommendations/feedback').set(u.auth).send({ songId: victim, action: 'explode' })).status).toBe(400);
  });

  it('uses collaborative filtering when enough similar listeners exist', async () => {
    const c = await catalog();
    const me = await makeUser();
    for (const s of c.rockSongs.slice(0, 3)) await listen(me.user._id, s);
    const target = c.jazzSongs[0]!; // only neighbours listen to this
    for (let i = 0; i < 4; i++) {
      const n = await makeUser();
      for (const s of c.rockSongs.slice(0, 3)) await listen(n.user._id, s);
      await listen(n.user._id, target);
    }
    const res = await recs(me.auth, '?limit=20');
    expect(res.body.data.strategy).toBe('hybrid_content_collaborative');
    const hit = res.body.data.items.find((i: { song: { id: string } }) => i.song.id === String(target._id));
    expect(hit).toBeTruthy();
    expect(hit.reasons.join(' ')).toMatch(/similar taste/);
  });

  it('falls back to content-based when too few neighbours', async () => {
    const c = await catalog();
    const me = await makeUser();
    const n = await makeUser();
    for (const s of c.rockSongs.slice(0, 3)) { await listen(me.user._id, s); await listen(n.user._id, s); }
    expect((await recs(me.auth)).body.data.strategy).toBe('content_based');
  });

  it('never recommends unapproved songs', async () => {
    const c = await catalog();
    const u = await makeUser();
    const pending = await makeSong(c.band._id, { genreIds: [c.rock._id], status: 'pending', playCount: 99999 });
    for (const s of c.rockSongs.slice(0, 3)) await listen(u.user._id, s);
    const ids = (await recs(u.auth, '?limit=50')).body.data.items.map((i: { song: { id: string } }) => i.song.id);
    expect(ids).not.toContain(String(pending._id));
  });

  it('daily mix is grouped by taste, has no overlaps and is stable within a day', async () => {
    const c = await catalog();
    const u = await makeUser();
    for (const s of c.rockSongs.slice(0, 3)) await listen(u.user._id, s);
    for (const s of c.jazzSongs.slice(0, 2)) await listen(u.user._id, s);
    const a = await request(app).get('/api/v1/recommendations/daily-mix').set(u.auth);
    const b = await request(app).get('/api/v1/recommendations/daily-mix').set(u.auth);
    expect(a.body.data.mixes.length).toBeGreaterThanOrEqual(2);
    expect(a.body.data.mixes[0].name).toMatch(/Daily Mix 1 · Rock/);
    const all = a.body.data.mixes.flatMap((m: { items: { song: { id: string } }[] }) => m.items.map((i) => i.song.id));
    expect(new Set(all).size).toBe(all.length);
    expect(JSON.stringify(a.body.data.mixes)).toEqual(JSON.stringify(b.body.data.mixes));
  });
});
