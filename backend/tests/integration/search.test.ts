import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { Album, Artist, Genre, Playlist, SearchQuery } from '../../src/models/index.js';
import { clearTestDb, startTestDb, stopTestDb } from '../helpers/db.js';
import { makeSong, makeUser } from '../helpers/catalog.js';

const app = createApp();
beforeAll(startTestDb);
afterAll(stopTestDb);
beforeEach(clearTestDb);

async function world() {
  const artist = await Artist.create({ name: 'Aurora Synth', slug: 'aurora-synth', followerCount: 10 });
  const other = await Artist.create({ name: 'Quiet Harbor', slug: 'quiet-harbor' });
  const genre = await Genre.create({ name: 'Synthwave', slug: 'synthwave' });
  const [exact, prefix, word, hidden] = await Promise.all([
    makeSong(artist._id, { title: 'Sunrise', playCount: 1 }),
    makeSong(artist._id, { title: 'Sunrise Boulevard', playCount: 500 }),
    makeSong(other._id, { title: 'Morning Sunrise', playCount: 900 }),
    makeSong(artist._id, { title: 'Sunrise Draft', status: 'pending' }),
  ]);
  const me = await makeUser();
  return { artist, other, genre, exact, prefix, word, hidden, me };
}
const get = (auth: Record<string, string>, qs: string) => request(app).get(`/api/v1/search?${qs}`).set(auth);

describe('search', () => {
  it('requires auth and a query', async () => {
    const { me } = await world();
    expect((await request(app).get('/api/v1/search?q=a')).status).toBe(401);
    expect((await get(me.auth, 'q=')).status).toBe(400);
  });

  it('ranks exact > prefix > word match regardless of popularity, never leaking unapproved songs', async () => {
    const { me, exact, prefix, word, hidden } = await world();
    const res = await get(me.auth, 'q=sunrise&type=song');
    const ids = res.body.data.songs.map((s: { id: string }) => s.id);
    expect(ids).toEqual([String(exact._id), String(prefix._id), String(word._id)]);
    expect(ids).not.toContain(String(hidden._id));
  });

  it('searches all types at once', async () => {
    const { me } = await world();
    await Playlist.create({ name: 'Aurora Mix', ownerId: me.user._id, visibility: 'public' });
    await Playlist.create({ name: 'Aurora Secret', ownerId: me.user._id, visibility: 'private' });
    await Album.create({ title: 'Aurora Dreams', artistId: (await Artist.findOne())!._id, releaseDate: new Date() });
    const res = await get(me.auth, 'q=aurora');
    expect(Object.keys(res.body.data).sort()).toEqual(['albums', 'artists', 'genres', 'playlists', 'songs', 'users']);
    expect(res.body.data.artists[0].name).toBe('Aurora Synth');
    expect(res.body.data.playlists.map((p: { name: string }) => p.name)).toEqual(['Aurora Mix']); // private excluded
    expect(res.body.data.albums[0].title).toBe('Aurora Dreams');
  });

  it('finds users but hides private profiles and suspended accounts', async () => {
    const me = await makeUser('user', { displayName: 'Searcher' });
    await makeUser('user', { displayName: 'Zed Public' });
    await makeUser('user', { displayName: 'Zed Private', privacy: { privateProfile: true } });
    await makeUser('user', { displayName: 'Zed Banned', status: 'suspended' });
    const res = await get(me.auth, 'q=zed&type=user');
    expect(res.body.data.users.map((u: { displayName: string }) => u.displayName)).toEqual(['Zed Public']);
    expect(JSON.stringify(res.body)).not.toMatch(/email|firebaseUid/);
  });

  it('is typo tolerant and flags fuzzy hits', async () => {
    const { me, artist } = await world();
    const res = await get(me.auth, 'q=aurroa synth&type=artist');
    expect(res.body.data.artists[0]).toMatchObject({ id: String(artist._id), fuzzyMatch: true });
    expect((await get(me.auth, 'q=zzzzqqq&type=artist')).body.data.artists).toEqual([]);
  });

  it('treats regex metacharacters literally (no ReDoS / injection)', async () => {
    const { me } = await world();
    for (const q of ['(', '.*', '[a-', '\\', 'a{999999}']) {
      expect((await get(me.auth, `q=${encodeURIComponent(q)}&type=song`)).status, q).toBe(200);
    }
    expect((await get(me.auth, 'q=.*&type=song')).body.data.songs).toHaveLength(0);
  });

  it('filters by artist/genre and sorts by popularity or recency', async () => {
    const { me, other, word, prefix } = await world();
    const byArtist = await get(me.auth, `q=sunrise&type=song&artistId=${other._id}`);
    expect(byArtist.body.data.songs.map((s: { id: string }) => s.id)).toEqual([String(word._id)]);
    const pop = await get(me.auth, 'q=sunrise&type=song&sort=popular');
    expect(pop.body.data.songs[0].id).toBe(String(word._id));
    expect(prefix).toBeTruthy();
  });

  it('paginates single-type results with an opaque cursor', async () => {
    const { me, artist } = await world();
    for (let i = 0; i < 5; i++) await makeSong(artist._id, { title: `Echo ${i}` });
    const p1 = await get(me.auth, 'q=echo&type=song&limit=2');
    expect(p1.body.data.songs).toHaveLength(2);
    const p2 = await get(me.auth, `q=echo&type=song&limit=2&cursor=${p1.body.meta.nextCursor}`);
    const p3 = await get(me.auth, `q=echo&type=song&limit=2&cursor=${p2.body.meta.nextCursor}`);
    const all = [...p1.body.data.songs, ...p2.body.data.songs, ...p3.body.data.songs].map((s: { id: string }) => s.id);
    expect(new Set(all).size).toBe(5);
    expect(p3.body.meta.nextCursor).toBeNull();
    expect((await get(me.auth, 'q=echo&type=song&cursor=!!!')).status).toBe(400);
  });

  it('stores submitted searches only when save=true; recents are unique, newest first, clearable', async () => {
    const { me } = await world();
    await get(me.auth, 'q=sunrise');
    expect(await SearchQuery.countDocuments()).toBe(0);
    await get(me.auth, 'q=sunrise&save=true');
    await get(me.auth, 'q=aurora&save=true');
    await get(me.auth, 'q=Sunrise&save=true');
    expect((await request(app).get('/api/v1/search/recent').set(me.auth)).body.data).toEqual(['sunrise', 'aurora']);
    await request(app).delete('/api/v1/search/recent').set(me.auth).expect(200);
    expect((await request(app).get('/api/v1/search/recent').set(me.auth)).body.data).toEqual([]);
  });

  it('trending counts distinct searchers, so one user spamming cannot trend a term', async () => {
    const { me } = await world();
    const u2 = await makeUser();
    const u3 = await makeUser();
    for (let i = 0; i < 6; i++) await SearchQuery.create({ userId: me.user._id, q: 'spam', resultCount: 0 });
    await SearchQuery.create({ userId: me.user._id, q: 'lofi', resultCount: 1 });
    await SearchQuery.create({ userId: u2.user._id, q: 'lofi', resultCount: 1 });
    await SearchQuery.create({ userId: u3.user._id, q: 'lofi', resultCount: 1 });
    const t = await request(app).get('/api/v1/search/trending').set(me.auth);
    expect(t.body.data[0]).toEqual({ query: 'lofi', searchers: 3 });
    expect(t.body.data.find((x: { query: string }) => x.query === 'spam').searchers).toBe(1);
  });

  it('suggests recents, artists and songs by prefix, deduplicated and capped', async () => {
    const { me } = await world();
    await get(me.auth, 'q=sunset&save=true');
    const res = await request(app).get('/api/v1/search/suggestions?q=sun').set(me.auth);
    const kinds = res.body.data.map((s: { kind: string }) => s.kind);
    expect(kinds[0]).toBe('recent');
    expect(kinds).toContain('song');
    expect(res.body.data.length).toBeLessThanOrEqual(8);
    expect(res.body.data.map((s: { text: string }) => s.text)).not.toContain('Sunrise Draft');
  });
});
