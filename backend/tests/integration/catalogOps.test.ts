import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { Album, Artist, AuditLog, Genre } from '../../src/models/index.js';
import { clearTestDb, startTestDb, stopTestDb } from '../helpers/db.js';
import { makeCatalog, makeSong, makeUser } from '../helpers/catalog.js';

const app = createApp();
beforeAll(startTestDb);
afterAll(stopTestDb);
beforeEach(clearTestDb);

describe('admin catalogue management', () => {
  it('lists artists in every status with search and pagination; non-admins are refused', async () => {
    const admin = await makeUser('admin'); const { auth } = await makeUser();
    await Artist.create([{ name: 'Alpha', slug: 'alpha' }, { name: 'Alpine', slug: 'alpine', status: 'pending' }, { name: 'Beta', slug: 'beta', status: 'removed' }]);
    const all = await request(app).get('/api/v1/admin/artists').set(admin.auth);
    expect(all.body.data.map((a: { name: string }) => a.name).sort()).toEqual(['Alpha', 'Alpine', 'Beta']);
    expect((await request(app).get('/api/v1/admin/artists?status=pending').set(admin.auth)).body.data.map((a: { name: string }) => a.name)).toEqual(['Alpine']);
    expect((await request(app).get('/api/v1/admin/artists?q=alp&limit=1').set(admin.auth)).body.meta.nextCursor).toBeTruthy();
    expect((await request(app).get('/api/v1/admin/artists').set(auth)).status).toBe(403);
  });

  it('verifies/edits an artist with an audit trail that records before and after', async () => {
    const admin = await makeUser('admin');
    const a = await Artist.create({ name: 'Nova', slug: 'nova' });
    const r = await request(app).patch(`/api/v1/admin/artists/${a._id}`).set(admin.auth).send({ verified: true, bio: 'Hello' });
    expect(r.body.data).toMatchObject({ verified: true, bio: 'Hello' });
    const log = await AuditLog.findOne({ action: 'artist.update' });
    expect(log?.before).toMatchObject({ verified: false });
    expect(String(log?.targetId)).toBe(String(a._id));
    expect((await request(app).patch(`/api/v1/admin/artists/${a._id}`).set(admin.auth).send({})).status).toBe(400);
    expect((await request(app).patch(`/api/v1/admin/artists/${a._id}`).set(admin.auth).send({ followerCount: 1e6 })).status).toBe(400); // counters aren't editable
    expect((await request(app).patch('/api/v1/admin/artists/64b7f0f0f0f0f0f0f0f0f0f0').set(admin.auth).send({ verified: true })).status).toBe(404);
  });

  it('moderates albums: removing hides them from the public catalogue', async () => {
    const admin = await makeUser('admin'); const viewer = await makeUser();
    const cat = await makeCatalog();
    expect((await request(app).get('/api/v1/albums').set(viewer.auth)).body.data).toHaveLength(1);
    await request(app).patch(`/api/v1/admin/albums/${cat.album._id}`).set(admin.auth).send({ status: 'removed' }).expect(200);
    expect((await request(app).get('/api/v1/albums').set(viewer.auth)).body.data).toHaveLength(0);
    expect((await request(app).get('/api/v1/admin/albums?status=removed').set(admin.auth)).body.data).toHaveLength(1);
    expect((await request(app).patch(`/api/v1/admin/albums/${cat.album._id}`).set(admin.auth).send({ status: 'bogus' })).status).toBe(400);
  });

  it('deletes only unused genres', async () => {
    const admin = await makeUser('admin');
    const cat = await makeCatalog();
    await makeSong(cat.artist._id, { genreIds: [cat.genre._id] });
    expect((await request(app).delete(`/api/v1/admin/genres/${cat.genre._id}`).set(admin.auth)).status).toBe(400);
    const unused = await Genre.create({ name: 'Unused', slug: 'unused' });
    await request(app).delete(`/api/v1/admin/genres/${unused._id}`).set(admin.auth).expect(200);
    expect(await Genre.countDocuments({ slug: 'unused' })).toBe(0);
  });
});

describe('artist self-service', () => {
  it('shows an artist their own songs in every status (and nobody else\'s)', async () => {
    const cat = await makeCatalog();
    const other = await Artist.create({ name: 'Other', slug: 'other' });
    await makeSong(cat.artist._id, { title: 'Live' }); await makeSong(cat.artist._id, { title: 'Draft', status: 'pending' }); await makeSong(other._id, { title: 'NotMine' });
    const me = await makeUser('artist', { artistId: cat.artist._id });
    const r = await request(app).get('/api/v1/artist-dashboard/songs').set(me.auth);
    expect(r.body.data.map((s: { title: string }) => s.title).sort()).toEqual(['Draft', 'Live']);
    expect((await request(app).get('/api/v1/artist-dashboard/songs?status=pending').set(me.auth)).body.data.map((s: { title: string }) => s.title)).toEqual(['Draft']);
  });

  it('edits only name/bio/image; cannot verify themselves or touch status/counters', async () => {
    const cat = await makeCatalog();
    const me = await makeUser('artist', { artistId: cat.artist._id });
    const ok = await request(app).patch('/api/v1/artist-dashboard/profile').set(me.auth).send({ bio: 'New bio' });
    expect(ok.body.data).toMatchObject({ bio: 'New bio', verified: false });
    for (const bad of [{ verified: true }, { status: 'approved' }, { followerCount: 99 }, {}]) {
      expect((await request(app).patch('/api/v1/artist-dashboard/profile').set(me.auth).send(bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect((await Artist.findById(cat.artist._id))?.verified).toBe(false);
  });

  it('creates albums for themselves only: forced to their own artist, starting pending and hidden', async () => {
    const cat = await makeCatalog();
    const other = await Artist.create({ name: 'Other', slug: 'other' });
    const me = await makeUser('artist', { artistId: cat.artist._id }); const viewer = await makeUser();
    const r = await request(app).post('/api/v1/artist-dashboard/albums').set(me.auth).send({ title: 'Debut', releaseDate: '2026-01-01', genreIds: [String(cat.genre._id)] });
    expect(r.status).toBe(201);
    expect(r.body.data).toMatchObject({ title: 'Debut', status: 'pending' });
    expect(String((await Album.findById(r.body.data.id))?.artistId)).toBe(String(cat.artist._id));
    expect((await request(app).post('/api/v1/artist-dashboard/albums').set(me.auth).send({ title: 'Hijack', releaseDate: '2026-01-01', artistId: String(other._id) })).status).toBe(400); // strict
    expect((await request(app).get('/api/v1/albums').set(viewer.auth)).body.data.map((a: { title: string }) => a.title)).toEqual(['Test Album']); // pending album hidden
    expect((await request(app).get('/api/v1/artist-dashboard/albums').set(me.auth)).body.data.map((a: { title: string }) => a.title).sort()).toEqual(['Debut', 'Test Album']);
    expect((await request(app).post('/api/v1/artist-dashboard/albums').set(me.auth).send({ title: 'X', releaseDate: '2026-01-01', genreIds: ['64b7f0f0f0f0f0f0f0f0f0f0'] })).status).toBe(400);
  });

  it('admin approval makes an artist album public', async () => {
    const cat = await makeCatalog(); const admin = await makeUser('admin'); const viewer = await makeUser();
    const me = await makeUser('artist', { artistId: cat.artist._id });
    const id = (await request(app).post('/api/v1/artist-dashboard/albums').set(me.auth).send({ title: 'Debut', releaseDate: '2026-01-01' })).body.data.id;
    await request(app).patch(`/api/v1/admin/albums/${id}`).set(admin.auth).send({ status: 'approved' }).expect(200);
    expect((await request(app).get(`/api/v1/albums/${id}`).set(viewer.auth)).status).toBe(200);
  });

  it('refuses regular users and artist accounts without a profile', async () => {
    const user = await makeUser(); const orphan = await makeUser('artist');
    for (const p of ['/profile', '/songs', '/albums']) {
      expect((await request(app).get(`/api/v1/artist-dashboard${p}`).set(user.auth)).status, p).toBe(403);
      expect((await request(app).get(`/api/v1/artist-dashboard${p}`).set(orphan.auth)).status, p).toBe(403);
    }
  });
});
