import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { createApp } from '../../src/app.js';
import { Album, AuditLog, Artist, Song } from '../../src/models/index.js';
import { generateWav } from '../../src/utils/wav.js';
import { clearTestDb, startTestDb, stopTestDb } from '../helpers/db.js';
import { makeCatalog, makeUser } from '../helpers/catalog.js';

const app = createApp();
const wav = generateWav(1, 440);
beforeAll(startTestDb);
afterAll(stopTestDb);
beforeEach(clearTestDb);

const upload = (auth: Record<string, string>, fields: Record<string, string>, file: Buffer = wav, name = 'a.wav', url = '/api/v1/songs') => {
  let r = request(app).post(url).set(auth);
  for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
  return r.attach('audio', file, name);
};
const base = { title: 'Song', durationSec: '1', license: 'CC0' };

async function adminSong(extra: Record<string, string> = {}) {
  const admin = await makeUser('admin');
  const cat = await makeCatalog();
  const res = await upload(admin.auth, { ...base, artistId: String(cat.artist._id), albumId: String(cat.album._id), ...extra });
  return { admin, cat, res, id: res.body.data?.id as string };
}

describe('catalog access & listing', () => {
  it('requires authentication on every catalog route', async () => {
    for (const p of ['/songs', '/albums', '/artists', '/genres']) {
      expect((await request(app).get(`/api/v1${p}`)).status, p).toBe(401);
    }
  });

  it('admin upload creates an approved song, hides storage internals and audits', async () => {
    const { res, cat } = await adminSong();
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ title: 'Song', status: 'approved', mimeType: 'audio/wav', artist: { name: 'Test Artist' } });
    expect(JSON.stringify(res.body)).not.toMatch(/audio\/[a-z0-9]+\.wav|"key"|sizeBytes/);
    expect((await Album.findById(cat.album._id))?.trackCount).toBe(1);
    expect(await AuditLog.countDocuments({ action: 'song.create' })).toBe(1);
  });

  it('paginates with stable keyset cursors without duplicates or gaps', async () => {
    const { admin, cat } = await adminSong();
    for (let i = 0; i < 4; i++) await upload(admin.auth, { ...base, title: `S${i}`, artistId: String(cat.artist._id) });
    const seen: string[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 5; page++) {
      const res = await request(app).get('/api/v1/songs').query({ limit: 2, ...(cursor ? { cursor } : {}) }).set(admin.auth);
      seen.push(...res.body.data.map((s: { id: string }) => s.id));
      cursor = res.body.meta.nextCursor;
      if (!cursor) break;
    }
    expect(seen).toHaveLength(5);
    expect(new Set(seen).size).toBe(5);
  });

  it('sorts by popularity and filters by genre/artist', async () => {
    const { admin, cat, id } = await adminSong({ genreIds: '' });
    await Song.updateOne({ _id: id }, { playCount: 50 });
    const second = await upload(admin.auth, { ...base, title: 'Other', artistId: String(cat.artist._id), genreIds: String(cat.genre._id) });
    const pop = await request(app).get('/api/v1/songs?sort=popular').set(admin.auth);
    expect(pop.body.data[0].id).toBe(id);
    const byGenre = await request(app).get(`/api/v1/songs?genreId=${cat.genre._id}`).set(admin.auth);
    expect(byGenre.body.data.map((s: { id: string }) => s.id)).toEqual([second.body.data.id]);
  });

  it('rejects malformed ids/cursors with 400, unknown with 404', async () => {
    const { auth } = await makeUser();
    expect((await request(app).get('/api/v1/songs/not-an-id').set(auth)).status).toBe(400);
    expect((await request(app).get('/api/v1/songs?cursor=garbage').set(auth)).status).toBe(400);
    expect((await request(app).get('/api/v1/songs/64b7f0f0f0f0f0f0f0f0f0f0').set(auth)).status).toBe(404);
    expect((await request(app).get('/api/v1/songs?limit=500').set(auth)).status).toBe(400);
  });

  it('album detail lists tracks; artist detail lists popular songs and follow state', async () => {
    const { admin, cat } = await adminSong();
    const album = await request(app).get(`/api/v1/albums/${cat.album._id}`).set(admin.auth);
    expect(album.body.data.tracks).toHaveLength(1);
    const artist = await request(app).get(`/api/v1/artists/${cat.artist._id}`).set(admin.auth);
    expect(artist.body.data).toMatchObject({ isFollowing: false });
    expect(artist.body.data.popularSongs).toHaveLength(1);
  });

  it('artist follow is idempotent and keeps the counter accurate', async () => {
    const { cat } = await adminSong();
    const { auth } = await makeUser();
    await request(app).post(`/api/v1/artists/${cat.artist._id}/follow`).set(auth).expect(200);
    const again = await request(app).post(`/api/v1/artists/${cat.artist._id}/follow`).set(auth);
    expect(again.body.data.changed).toBe(false);
    expect((await Artist.findById(cat.artist._id))?.followerCount).toBe(1);
    await request(app).delete(`/api/v1/artists/${cat.artist._id}/follow`).set(auth).expect(200);
    await request(app).delete(`/api/v1/artists/${cat.artist._id}/follow`).set(auth).expect(200);
    expect((await Artist.findById(cat.artist._id))?.followerCount).toBe(0);
  });
});

describe('uploads & moderation', () => {
  it('rejects non-audio disguised as .mp3 and leaves nothing stored', async () => {
    const admin = await makeUser('admin');
    const cat = await makeCatalog();
    const res = await upload(admin.auth, { ...base, artistId: String(cat.artist._id) }, Buffer.from('<script>alert(1)</script>'), 'evil.mp3');
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/Unsupported or corrupt/);
    expect(await Song.countDocuments()).toBe(0);
  });

  it('regular users cannot upload (403); missing file and bad fields are 400', async () => {
    const { auth } = await makeUser('user');
    expect((await upload(auth, base)).status).toBe(403);
    const admin = await makeUser('admin');
    expect((await request(app).post('/api/v1/songs').set(admin.auth).field('title', 'x')).status).toBe(400);
    const cat = await makeCatalog();
    const bad = await upload(admin.auth, { title: '', durationSec: '-5', license: 'x', artistId: String(cat.artist._id) });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('artist uploads are pending, hidden from the public, then approved by an admin', async () => {
    const cat = await makeCatalog();
    const artistUser = await makeUser('artist', { artistId: cat.artist._id });
    const up = await upload(artistUser.auth, { ...base, albumId: String(cat.album._id), artistId: String(cat.artist._id) });
    expect(up.status).toBe(201);
    expect(up.body.data.status).toBe('pending');
    const id = up.body.data.id as string;

    const viewer = await makeUser('user');
    expect((await request(app).get('/api/v1/songs').set(viewer.auth)).body.data).toHaveLength(0);
    expect((await request(app).get(`/api/v1/songs/${id}`).set(viewer.auth)).status).toBe(404);
    expect((await request(app).get(`/api/v1/songs/${id}`).set(artistUser.auth)).status).toBe(200);
    expect((await request(app).get(`/api/v1/songs/${id}/stream-url`).set(viewer.auth)).status).toBe(404);

    // artist cannot self-approve
    expect((await request(app).patch(`/api/v1/songs/${id}`).set(artistUser.auth).send({ status: 'approved' })).status).toBe(400);
    expect((await request(app).patch('/api/v1/admin/songs/' + id).set(artistUser.auth).send({ status: 'approved' })).status).toBe(403);

    const admin = await makeUser('admin');
    await request(app).patch(`/api/v1/admin/songs/${id}`).set(admin.auth).send({ status: 'approved' }).expect(200);
    expect((await request(app).get('/api/v1/songs').set(viewer.auth)).body.data).toHaveLength(1);
    expect((await Album.findById(cat.album._id))?.trackCount).toBe(1);
  });

  it('artists cannot mark their own uploads premium-only (admin decision), but admins can', async () => {
    const cat = await makeCatalog();
    const artist = await makeUser('artist', { artistId: cat.artist._id });
    const a = await upload(artist.auth, { ...base, premiumOnly: 'true' });
    expect(a.body.data.premiumOnly).toBe(false);
    const admin = await makeUser('admin');
    const b = await upload(admin.auth, { ...base, artistId: String(cat.artist._id), premiumOnly: 'true' });
    expect(b.body.data.premiumOnly).toBe(true);
  });

  it('artist ignores a forged artistId and cannot edit another artist\'s song', async () => {
    const cat = await makeCatalog();
    const other = await Artist.create({ name: 'Other', slug: 'other' });
    const mine = await makeUser('artist', { artistId: cat.artist._id });
    const up = await upload(mine.auth, { ...base, artistId: String(other._id) });
    expect(up.body.data.artist.id).toBe(String(cat.artist._id));

    const theirs = await makeUser('artist', { artistId: other._id });
    expect((await request(app).patch(`/api/v1/songs/${up.body.data.id}`).set(theirs.auth).send({ title: 'hijack' })).status).toBe(404);
    expect((await request(app).delete(`/api/v1/songs/${up.body.data.id}`).set(theirs.auth)).status).toBe(404);
  });

  it('artist cannot attach a song to another artist\'s album', async () => {
    const cat = await makeCatalog();
    const otherArtist = await Artist.create({ name: 'Other', slug: 'other' });
    const otherAlbum = await Album.create({ title: 'X', artistId: otherArtist._id, releaseDate: new Date() });
    const mine = await makeUser('artist', { artistId: cat.artist._id });
    expect((await upload(mine.auth, { ...base, albumId: String(otherAlbum._id) })).status).toBe(400);
  });

  it('admin routes are forbidden to non-admins', async () => {
    const { auth } = await makeUser('user');
    expect((await request(app).get('/api/v1/admin/songs').set(auth)).status).toBe(403);
    expect((await request(app).post('/api/v1/admin/genres').set(auth).send({ name: 'x' })).status).toBe(403);
  });

  it('admin can create genre/artist (linking an owner makes them an artist)/album', async () => {
    const admin = await makeUser('admin');
    const g = await request(app).post('/api/v1/admin/genres').set(admin.auth).send({ name: 'Lo-Fi' });
    expect(g.status).toBe(201);
    expect((await request(app).post('/api/v1/admin/genres').set(admin.auth).send({ name: 'Lo-Fi' })).status).toBe(409);
    const owner = await makeUser('user');
    const a = await request(app).post('/api/v1/admin/artists').set(admin.auth).send({ name: 'Nova', ownerUserId: String(owner.user._id), genreIds: [g.body.data.id] });
    expect(a.status).toBe(201);
    const al = await request(app).post('/api/v1/admin/albums').set(admin.auth).send({ title: 'First', artistId: a.body.data.id, releaseDate: '2025-05-01' });
    expect(al.status).toBe(201);
    const { User } = await import('../../src/models/index.js');
    expect((await User.findById(owner.user._id))?.role).toBe('artist');
  });

  it('soft delete hides the song, blocks streaming and removes the file', async () => {
    const { admin, id } = await adminSong();
    const doc = await Song.findById(id).select('+audio.key');
    const { resolve } = await import('node:path');
    const file = resolve(process.env.STORAGE_DIR!, doc!.audio!.key);
    expect(existsSync(file)).toBe(true);
    await request(app).delete(`/api/v1/admin/songs/${id}`).set(admin.auth).expect(200);
    expect(existsSync(file)).toBe(false);
    expect((await request(app).get('/api/v1/songs').set(admin.auth)).body.data).toHaveLength(0);
    expect((await request(app).get(`/api/v1/songs/${id}/stream`).set(admin.auth)).status).toBe(404);
  });
});

describe('secure streaming', () => {
  it('rejects unauthenticated and garbage signatures', async () => {
    const { id } = await adminSong();
    expect((await request(app).get(`/api/v1/songs/${id}/stream`)).status).toBe(401);
    expect((await request(app).get(`/api/v1/songs/${id}/stream?uid=x&exp=9999999999&sig=bad`)).status).toBe(401);
  });

  it('serves the whole file with Accept-Ranges for a bearer token', async () => {
    const { admin, id } = await adminSong();
    const res = await request(app).get(`/api/v1/songs/${id}/stream`).set(admin.auth).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(res.status).toBe(200);
    expect(res.headers['accept-ranges']).toBe('bytes');
    expect(res.headers['content-type']).toBe('audio/wav');
    expect(res.headers['cache-control']).toMatch(/no-store/);
    expect(res.headers['cross-origin-resource-policy']).toBe('cross-origin'); // lets a web player on another origin use <audio>
    expect(Buffer.compare(res.body as Buffer, wav)).toBe(0);
  });

  const getRange = (id: string, auth: Record<string, string>, range: string) =>
    request(app).get(`/api/v1/songs/${id}/stream`).set(auth).set('Range', range).buffer(true).parse((r, cb) => {
      const c: Buffer[] = [];
      r.on('data', (d: Buffer) => c.push(d));
      r.on('end', () => cb(null, Buffer.concat(c)));
    });

  it('honours Range requests (206), suffix ranges, and rejects unsatisfiable ones (416)', async () => {
    const { admin, id } = await adminSong();
    const part = await getRange(id, admin.auth, 'bytes=100-199');
    expect(part.status).toBe(206);
    expect(part.headers['content-range']).toBe(`bytes 100-199/${wav.length}`);
    expect(Buffer.compare(part.body as Buffer, wav.subarray(100, 200))).toBe(0);

    const tail = await getRange(id, admin.auth, 'bytes=-50');
    expect(tail.status).toBe(206);
    expect(Buffer.compare(tail.body as Buffer, wav.subarray(wav.length - 50))).toBe(0);

    const open = await getRange(id, admin.auth, `bytes=${wav.length - 10}-`);
    expect((open.body as Buffer).length).toBe(10);

    const bad = await request(app).get(`/api/v1/songs/${id}/stream`).set(admin.auth).set('Range', `bytes=${wav.length + 5}-`);
    expect(bad.status).toBe(416);
    expect(bad.headers['content-range']).toBe(`bytes */${wav.length}`);
    expect((await request(app).get(`/api/v1/songs/${id}/stream`).set(admin.auth).set('Range', 'bytes=abc')).status).toBe(416);
  });

  it('signed URLs work without a bearer header, are bound to song+user, and expire', async () => {
    const { admin, id, cat } = await adminSong();
    const { auth } = await makeUser();
    const minted = await request(app).get(`/api/v1/songs/${id}/stream-url`).set(auth).expect(200);
    const url = new URL(minted.body.data.url);
    const path = url.pathname + url.search;
    expect((await request(app).get(path)).status).toBe(200);

    // tampered user id
    const tampered = new URL(url);
    tampered.searchParams.set('uid', String(admin.user._id));
    expect((await request(app).get(tampered.pathname + tampered.search)).status).toBe(401);

    // replayed against a different song
    const other = await upload(admin.auth, { ...base, title: 'B', artistId: String(cat.artist._id) });
    expect((await request(app).get(path.replace(id, other.body.data.id))).status).toBe(401);

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 10 * 60_000);
    const expired = await request(app).get(path);
    vi.useRealTimers();
    expect(expired.status).toBe(401);
    expect(expired.body.error.message).toMatch(/expired/);
  });

  it('enforces premium entitlement from the DB plan, not the client', async () => {
    const { id } = await adminSong();
    await Song.updateOne({ _id: id }, { premiumOnly: true });
    const free = await makeUser('user');
    expect((await request(app).get(`/api/v1/songs/${id}/stream-url`).set(free.auth)).status).toBe(403);
    expect((await request(app).get(`/api/v1/songs/${id}/stream`).set(free.auth).set('x-plan', 'premium')).status).toBe(403);
    const premium = await makeUser('user', { plan: 'premium' });
    expect((await request(app).get(`/api/v1/songs/${id}/stream`).set(premium.auth)).status).toBe(200);
  });

  it('refuses to stream for a suspended account even with a valid signature', async () => {
    const { id } = await adminSong();
    const u = await makeUser();
    const minted = await request(app).get(`/api/v1/songs/${id}/stream-url`).set(u.auth);
    const { User } = await import('../../src/models/index.js');
    await User.updateOne({ _id: u.user._id }, { status: 'suspended' });
    const url = new URL(minted.body.data.url);
    expect((await request(app).get(url.pathname + url.search)).status).toBe(401);
  });

  it('lets admins and the owning artist (only) stream a song that is still pending review', async () => {
    const cat = await makeCatalog();
    const owner = await makeUser('artist', { artistId: cat.artist._id });
    const admin = await makeUser('admin');
    const rival = await makeUser('artist', { artistId: (await Artist.create({ name: 'Rival', slug: 'rival' }))._id });
    const listener = await makeUser();
    const up = await upload(owner.auth, { ...base, albumId: String(cat.album._id) });
    expect(up.body.data.status).toBe('pending');
    const id = up.body.data.id as string;
    const stream = (u: { auth: Record<string, string> }) => request(app).get(`/api/v1/songs/${id}/stream`).set(u.auth).set('Range', 'bytes=0-9');
    expect((await stream(admin)).status).toBe(206);
    expect((await stream(owner)).status).toBe(206);
    expect((await stream(rival)).status).toBe(404); // another artist can't hear it
    expect((await stream(listener)).status).toBe(404); // and neither can the public
    expect((await request(app).get(`/api/v1/songs/${id}/stream-url`).set(listener.auth)).status).toBe(404);
    expect((await request(app).get(`/api/v1/songs/${id}/stream-url`).set(admin.auth)).status).toBe(200);

    await request(app).delete(`/api/v1/admin/songs/${id}`).set(admin.auth).expect(200); // removed: no file, no one can stream
    expect((await stream(admin)).status).toBe(404);
  });

  it('stored file matches what was uploaded', async () => {
    const { id } = await adminSong();
    const doc = await Song.findById(id).select('+audio.key');
    const { resolve } = await import('node:path');
    expect(Buffer.compare(readFileSync(resolve(process.env.STORAGE_DIR!, doc!.audio!.key)), wav)).toBe(0);
  });
});
