import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { ActivityEvent, Album, ListeningHistory, Song } from '../../src/models/index.js';
import { clearTestDb, startTestDb, stopTestDb } from '../helpers/db.js';
import { makeCatalog, makeSong, makeUser } from '../helpers/catalog.js';

const app = createApp();
beforeAll(startTestDb);
afterAll(stopTestDb);
beforeEach(clearTestDb);

describe('library & likes', () => {
  it('likes are idempotent, counters exact, unknown targets 404', async () => {
    const cat = await makeCatalog();
    const song = await makeSong(cat.artist._id);
    const u = await makeUser();
    const like = () => request(app).post('/api/v1/library/likes').set(u.auth).send({ targetType: 'song', targetId: String(song._id) });
    expect((await like()).body.data.changed).toBe(true);
    expect((await like()).body.data.changed).toBe(false);
    expect((await Song.findById(song._id))?.likeCount).toBe(1);
    await request(app).delete(`/api/v1/library/likes/song/${song._id}`).set(u.auth).expect(200);
    await request(app).delete(`/api/v1/library/likes/song/${song._id}`).set(u.auth).expect(200);
    expect((await Song.findById(song._id))?.likeCount).toBe(0);
    expect((await request(app).post('/api/v1/library/likes').set(u.auth).send({ targetType: 'song', targetId: '64b7f0f0f0f0f0f0f0f0f0f0' })).status).toBe(404);
    expect((await request(app).post('/api/v1/library/likes').set(u.auth).send({ targetType: 'playlist', targetId: String(song._id) })).status).toBe(400);
  });

  it('concurrent duplicate likes count once', async () => {
    const cat = await makeCatalog();
    const song = await makeSong(cat.artist._id);
    const u = await makeUser();
    await Promise.all([1, 2, 3, 4].map(() => request(app).post('/api/v1/library/likes').set(u.auth).send({ targetType: 'song', targetId: String(song._id) })));
    expect((await Song.findById(song._id))?.likeCount).toBe(1);
  });

  it('lists liked songs newest-first with cursor pagination and skips removed songs', async () => {
    const cat = await makeCatalog();
    const songs = await Promise.all([1, 2, 3, 4].map(() => makeSong(cat.artist._id)));
    const u = await makeUser();
    for (const s of songs) await request(app).post('/api/v1/library/likes').set(u.auth).send({ targetType: 'song', targetId: String(s._id) });
    await songs[1]!.updateOne({ status: 'removed' });
    const p1 = await request(app).get('/api/v1/library/liked-songs?limit=2').set(u.auth);
    expect(p1.body.data.map((s: { id: string }) => s.id)).toEqual([String(songs[3]!._id), String(songs[2]!._id)]);
    const p2 = await request(app).get(`/api/v1/library/liked-songs?limit=2&cursor=${p1.body.meta.nextCursor}`).set(u.auth);
    expect(p2.body.data.map((s: { id: string }) => s.id)).toEqual([String(songs[0]!._id)]);
    expect(p2.body.meta.nextCursor).toBeNull();
  });

  it('saves albums, lists followed artists, and reports overview counts', async () => {
    const cat = await makeCatalog();
    const u = await makeUser();
    await request(app).post('/api/v1/library/likes').set(u.auth).send({ targetType: 'album', targetId: String(cat.album._id) }).expect(200);
    await request(app).post(`/api/v1/artists/${cat.artist._id}/follow`).set(u.auth).expect(200);
    expect((await Album.findById(cat.album._id))?.saveCount).toBe(1);
    expect((await request(app).get('/api/v1/library/albums').set(u.auth)).body.data[0].title).toBe('Test Album');
    expect((await request(app).get('/api/v1/library/artists').set(u.auth)).body.data[0].name).toBe('Test Artist');
    expect((await request(app).get('/api/v1/library').set(u.auth)).body.data).toEqual({ likedSongs: 0, savedAlbums: 1, followedArtists: 1, playlists: 0, followedPlaylists: 0 });
  });

  it('library is per-user', async () => {
    const cat = await makeCatalog();
    const song = await makeSong(cat.artist._id);
    const a = await makeUser();
    const b = await makeUser();
    await request(app).post('/api/v1/library/likes').set(a.auth).send({ targetType: 'song', targetId: String(song._id) });
    expect((await request(app).get('/api/v1/library/liked-songs').set(b.auth)).body.data).toHaveLength(0);
  });
});

describe('listening history', () => {
  const rec = (auth: Record<string, string>, body: object) => request(app).post('/api/v1/history').set(auth).send(body);

  it('counts a play at >=30s, dedupes rapid repeats, and takes artist/genre from the catalog', async () => {
    const cat = await makeCatalog();
    const song = await makeSong(cat.artist._id, { genreIds: [cat.genre._id] });
    const u = await makeUser();
    const r1 = await rec(u.auth, { songId: String(song._id), listenedSec: 45 });
    expect(r1.body.data).toMatchObject({ recorded: true, counted: true });
    expect((await rec(u.auth, { songId: String(song._id), listenedSec: 50 })).body.data.counted).toBe(false); // within 30s window
    expect((await Song.findById(song._id))?.playCount).toBe(1);
    const row = await ListeningHistory.findOne().lean();
    expect(String(row?.artistId)).toBe(String(cat.artist._id));
    expect(row?.genreIds.map(String)).toEqual([String(cat.genre._id)]);
    expect((await rec(u.auth, { songId: String(song._id), listenedSec: 45, artistId: 'x' })).status).toBe(400); // strict
  });

  it('short listens do not count; skips increment skipCount', async () => {
    const cat = await makeCatalog();
    const song = await makeSong(cat.artist._id);
    const u = await makeUser();
    await rec(u.auth, { songId: String(song._id), listenedSec: 5, skipped: true });
    const s = await Song.findById(song._id);
    expect(s).toMatchObject({ playCount: 0, skipCount: 1 });
  });

  it('is idempotent on clientEventId (offline retry)', async () => {
    const cat = await makeCatalog();
    const song = await makeSong(cat.artist._id);
    const u = await makeUser();
    const body = { songId: String(song._id), listenedSec: 60, clientEventId: 'evt-12345678' };
    expect((await rec(u.auth, body)).body.data.recorded).toBe(true);
    expect((await rec(u.auth, body)).body.data).toMatchObject({ recorded: false, duplicate: true });
    expect(await ListeningHistory.countDocuments()).toBe(1);
    expect((await Song.findById(song._id))?.playCount).toBe(1);
  });

  it('respects the privacy flag in the activity feed', async () => {
    const cat = await makeCatalog();
    const song = await makeSong(cat.artist._id);
    const hidden = await makeUser('user', { privacy: { hideListeningActivity: true } });
    await rec(hidden.auth, { songId: String(song._id), listenedSec: 60 });
    expect((await ActivityEvent.findOne({ userId: hidden.user._id }))?.visibility).toBe('private');
  });

  it('lists history, recent distinct songs with resume position, and clears', async () => {
    const cat = await makeCatalog();
    const [a, b] = await Promise.all([makeSong(cat.artist._id), makeSong(cat.artist._id)]);
    const u = await makeUser();
    await rec(u.auth, { songId: String(a!._id), listenedSec: 40, completed: true });
    await rec(u.auth, { songId: String(b!._id), listenedSec: 31, positionSec: 31 });
    await ListeningHistory.updateMany({}, { playedAt: new Date(Date.now() - 120_000) });
    await rec(u.auth, { songId: String(a!._id), listenedSec: 40, completed: true, positionSec: 100 });
    const recent = await request(app).get('/api/v1/history/recent').set(u.auth);
    expect(recent.body.data.map((r: { song: { id: string } }) => r.song.id)).toEqual([String(a!._id), String(b!._id)]);
    expect(recent.body.data[1].resumeAtSec).toBe(31);
    expect(recent.body.data[0].resumeAtSec).toBeNull();
    expect((await request(app).get('/api/v1/history?limit=2').set(u.auth)).body.meta.nextCursor).toBeTruthy();
    await request(app).delete(`/api/v1/history?songId=${a!._id}`).set(u.auth).expect(200);
    expect(await ListeningHistory.countDocuments({ songId: a!._id })).toBe(0);
    expect((await request(app).delete('/api/v1/history').set(u.auth)).body.data.deleted).toBe(1);
  });

  it('404s for unknown or unapproved songs', async () => {
    const cat = await makeCatalog();
    const song = await makeSong(cat.artist._id, { status: 'pending' });
    const u = await makeUser();
    expect((await rec(u.auth, { songId: String(song._id), listenedSec: 60 })).status).toBe(404);
  });
});
