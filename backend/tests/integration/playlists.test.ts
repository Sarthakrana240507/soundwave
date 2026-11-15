import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { Playlist } from '../../src/models/index.js';
import { clearTestDb, startTestDb, stopTestDb } from '../helpers/db.js';
import { makeCatalog, makeSong, makeUser } from '../helpers/catalog.js';

const app = createApp();
beforeAll(startTestDb);
afterAll(stopTestDb);
beforeEach(clearTestDb);

async function setup() {
  const cat = await makeCatalog();
  const owner = await makeUser();
  const songs = await Promise.all([1, 2, 3, 4, 5].map(() => makeSong(cat.artist._id)));
  const create = await request(app).post('/api/v1/playlists').set(owner.auth).send({ name: 'Mix', visibility: 'private' });
  return { cat, owner, songs, id: create.body.data.id as string, ids: songs.map((s) => String(s._id)) };
}
const add = (id: string, auth: Record<string, string>, songIds: string[], extra: object = {}) =>
  request(app).post(`/api/v1/playlists/${id}/songs`).set(auth).send({ songIds, ...extra });

describe('playlists', () => {
  it('creates, lists and fetches; unknown body keys are rejected', async () => {
    const { owner, id } = await setup();
    expect((await request(app).post('/api/v1/playlists').set(owner.auth).send({ name: 'x', ownerId: 'someone' })).status).toBe(400);
    const list = await request(app).get('/api/v1/playlists').set(owner.auth);
    expect(list.body.data.map((p: { id: string }) => p.id)).toEqual([id]);
    const one = await request(app).get(`/api/v1/playlists/${id}`).set(owner.auth);
    expect(one.body.data).toMatchObject({ name: 'Mix', role: 'owner', version: 1, trackCount: 0 });
  });

  it('private playlists are invisible (404) to others; public ones are readable but not editable', async () => {
    const { id, ids } = await setup();
    const other = await makeUser();
    expect((await request(app).get(`/api/v1/playlists/${id}`).set(other.auth)).status).toBe(404);
    await Playlist.updateOne({ _id: id }, { visibility: 'public' });
    const r = await request(app).get(`/api/v1/playlists/${id}`).set(other.auth);
    expect(r.status).toBe(200);
    expect(r.body.data.role).toBe('public');
    expect((await add(id, other.auth, [ids[0]!])).status).toBe(403);
    expect((await request(app).patch(`/api/v1/playlists/${id}`).set(other.auth).send({ name: 'hax' })).status).toBe(403);
    expect((await request(app).delete(`/api/v1/playlists/${id}`).set(other.auth)).status).toBe(403);
  });

  it('adds songs once (no duplicate membership), validates existence, bumps version', async () => {
    const { owner, id, ids } = await setup();
    const a = await add(id, owner.auth, [ids[0]!, ids[1]!, ids[0]!]);
    expect(a.body.data).toMatchObject({ version: 2, trackCount: 2 });
    const b = await add(id, owner.auth, [ids[1]!, ids[2]!]);
    expect(b.body.data).toMatchObject({ trackCount: 3, skippedDuplicates: [ids[1]] });
    expect((await add(id, owner.auth, ['64b7f0f0f0f0f0f0f0f0f0f0'])).status).toBe(400);
    const got = await request(app).get(`/api/v1/playlists/${id}`).set(owner.auth);
    expect(got.body.data.tracks.map((t: { id: string }) => t.id)).toEqual([ids[0], ids[1], ids[2]]);
  });

  it('removes and reorders; reorder must be an exact permutation', async () => {
    const { owner, id, ids } = await setup();
    await add(id, owner.auth, ids.slice(0, 3));
    const bad = await request(app).patch(`/api/v1/playlists/${id}/songs/order`).set(owner.auth).send({ songIds: [ids[0], ids[1]] });
    expect(bad.status).toBe(400);
    const dupe = await request(app).patch(`/api/v1/playlists/${id}/songs/order`).set(owner.auth).send({ songIds: [ids[0], ids[0], ids[1]] });
    expect(dupe.status).toBe(400);
    await request(app).patch(`/api/v1/playlists/${id}/songs/order`).set(owner.auth).send({ songIds: [ids[2], ids[0], ids[1]] }).expect(200);
    await request(app).delete(`/api/v1/playlists/${id}/songs/${ids[0]}`).set(owner.auth).expect(200);
    expect((await request(app).delete(`/api/v1/playlists/${id}/songs/${ids[0]}`).set(owner.auth)).status).toBe(404);
    const got = await request(app).get(`/api/v1/playlists/${id}`).set(owner.auth);
    expect(got.body.data.tracks.map((t: { id: string }) => t.id)).toEqual([ids[2], ids[1]]);
  });

  it('detects stale writes with 409 + currentVersion when expectedVersion is supplied', async () => {
    const { owner, id, ids } = await setup();
    await add(id, owner.auth, [ids[0]!]); // -> v2
    const stale = await add(id, owner.auth, [ids[1]!], { expectedVersion: 1 });
    expect(stale.status).toBe(409);
    expect(stale.body.error).toMatchObject({ code: 'VERSION_CONFLICT', details: { currentVersion: 2 } });
    expect((await add(id, owner.auth, [ids[1]!], { expectedVersion: 2 })).status).toBe(200);
  });

  it('concurrent adds without expectedVersion all succeed (no lost updates)', async () => {
    const { owner, id, ids } = await setup();
    const results = await Promise.all(ids.map((s) => add(id, owner.auth, [s])));
    expect(results.every((r) => r.status === 200)).toBe(true);
    const got = await request(app).get(`/api/v1/playlists/${id}`).set(owner.auth);
    expect(got.body.data.tracks).toHaveLength(5);
    expect(got.body.data.version).toBe(6);
  });

  it('collaboration: editor can add, viewer cannot, neither can rename; removal revokes access', async () => {
    const { owner, id, ids } = await setup();
    const editor = await makeUser();
    const viewer = await makeUser();
    // a stranger can't even see a private playlist, so managing collaborators is a 404, not a 403
    expect((await request(app).post(`/api/v1/playlists/${id}/collaborators`).set(editor.auth).send({ userId: String(viewer.user._id) })).status).toBe(404);
    await request(app).post(`/api/v1/playlists/${id}/collaborators`).set(owner.auth).send({ userId: String(editor.user._id), permission: 'edit' }).expect(201);
    await request(app).post(`/api/v1/playlists/${id}/collaborators`).set(owner.auth).send({ userId: String(viewer.user._id), permission: 'view' }).expect(201);

    expect((await add(id, editor.auth, [ids[0]!])).status).toBe(200);
    expect((await add(id, viewer.auth, [ids[1]!])).status).toBe(403);
    expect((await request(app).get(`/api/v1/playlists/${id}`).set(viewer.auth)).status).toBe(200);
    expect((await request(app).patch(`/api/v1/playlists/${id}`).set(editor.auth).send({ name: 'x' })).status).toBe(403);
    expect((await request(app).get('/api/v1/playlists').set(editor.auth)).body.data).toHaveLength(1);

    await request(app).delete(`/api/v1/playlists/${id}/collaborators/${editor.user._id}`).set(owner.auth).expect(200);
    expect((await add(id, editor.auth, [ids[2]!])).status).toBe(404);
    // a collaborator may leave on their own, but not remove someone else
    expect((await request(app).delete(`/api/v1/playlists/${id}/collaborators/${editor.user._id}`).set(viewer.auth)).status).toBe(403);
    await request(app).delete(`/api/v1/playlists/${id}/collaborators/${viewer.user._id}`).set(viewer.auth).expect(200);
  });

  it('records version history with who/what', async () => {
    const { owner, id, ids } = await setup();
    await add(id, owner.auth, [ids[0]!]);
    await request(app).patch(`/api/v1/playlists/${id}`).set(owner.auth).send({ name: 'Renamed' });
    const h = await request(app).get(`/api/v1/playlists/${id}/history`).set(owner.auth);
    expect(h.body.data.map((x: { action: string }) => x.action)).toEqual(['rename', 'add', 'create']);
    expect(h.body.data[0].by.displayName).toBeTruthy();
  });

  it('duplicates into a private copy owned by the caller; follow is idempotent; owner cannot follow', async () => {
    const { owner, id, ids } = await setup();
    await add(id, owner.auth, ids.slice(0, 2));
    await Playlist.updateOne({ _id: id }, { visibility: 'public' });
    const other = await makeUser();
    const copy = await request(app).post(`/api/v1/playlists/${id}/duplicate`).set(other.auth);
    expect(copy.status).toBe(201);
    expect(copy.body.data).toMatchObject({ trackCount: 2, visibility: 'private', role: 'owner' });

    await request(app).post(`/api/v1/playlists/${id}/follow`).set(other.auth).expect(200);
    await request(app).post(`/api/v1/playlists/${id}/follow`).set(other.auth).expect(200);
    expect((await Playlist.findById(id))?.followerCount).toBe(1);
    expect((await request(app).get('/api/v1/playlists?scope=followed').set(other.auth)).body.data.map((p: { id: string }) => p.id)).toEqual([id]);
    expect((await request(app).post(`/api/v1/playlists/${id}/follow`).set(owner.auth)).status).toBe(400);
    await request(app).delete(`/api/v1/playlists/${id}/follow`).set(other.auth).expect(200);
    expect((await Playlist.findById(id))?.followerCount).toBe(0);
  });

  it('share link requires public visibility; delete removes the playlist', async () => {
    const { owner, id } = await setup();
    expect((await request(app).get(`/api/v1/playlists/${id}/share`).set(owner.auth)).status).toBe(400);
    await request(app).patch(`/api/v1/playlists/${id}`).set(owner.auth).send({ visibility: 'public' }).expect(200);
    expect((await request(app).get(`/api/v1/playlists/${id}/share`).set(owner.auth)).body.data.url).toMatch(new RegExp(`/playlist/${id}$`));
    await request(app).delete(`/api/v1/playlists/${id}`).set(owner.auth).expect(200);
    expect((await request(app).get(`/api/v1/playlists/${id}`).set(owner.auth)).status).toBe(404);
  });

  it('hides songs that were later removed from the catalog', async () => {
    const { owner, id, ids, songs } = await setup();
    await add(id, owner.auth, ids.slice(0, 2));
    await songs[0]!.updateOne({ status: 'removed' });
    const got = await request(app).get(`/api/v1/playlists/${id}`).set(owner.auth);
    expect(got.body.data.tracks.map((t: { id: string }) => t.id)).toEqual([ids[1]]);
  });
});
