import type { Model } from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Album, Artist, Playlist, Song } from '../../src/models/index.js';
import { clearTestDb, startTestDb, stopTestDb } from '../helpers/db.js';
import { makeCatalog, makeSong, makeUser } from '../helpers/catalog.js';

/**
 * Keyset-paged lists sort by `<field> desc, _id desc`. If no index ends in `_id`, MongoDB cannot return rows in that order from the
 * index, fetches EVERY matching document and sorts them in memory on every request. That is invisible with a few hundred rows and
 * measurably slow at 30,000 (the original p50 for GET /songs was 223 ms). These tests ask MongoDB for the query plan and fail if a
 * blocking SORT stage appears, so the regression is caught at the source rather than by someone noticing slow pages.
 */
beforeAll(async () => {
  await startTestDb();
  await clearTestDb();
  const { artist, album } = await makeCatalog();
  const owner = await makeUser();
  for (let i = 0; i < 40; i++) await makeSong(artist._id, { albumId: album._id, playCount: i, genreIds: [], releasedAt: new Date(2020, 0, 1 + i) });
  await Playlist.create({ name: 'p', ownerId: owner.user._id, collaborators: [{ userId: owner.user._id, permission: 'edit' }] });
  await Promise.all([Song, Album, Artist, Playlist].map((m) => (m as Model<unknown>).syncIndexes()));
});
afterAll(stopTestDb);

type Node = { stage?: string; inputStage?: Node; inputStages?: Node[]; queryPlan?: Node; winningPlan?: Node; shards?: Node[] };
function stages(n: Node | undefined): string[] {
  if (!n) return [];
  return [n.stage, ...stages(n.inputStage), ...(n.inputStages ?? []).flatMap(stages), ...stages(n.queryPlan), ...stages(n.winningPlan)].filter((x): x is string => !!x);
}
async function plan(q: { explain: (v: string) => Promise<unknown> }) {
  const ex = (await q.explain('queryPlanner')) as { queryPlanner: { winningPlan: Node } };
  return stages(ex.queryPlanner.winningPlan);
}
const noMemorySort = (s: string[]) => expect(s, `plan: ${s.join(' → ')}`).not.toContain('SORT');
const usesIndex = (s: string[]) => expect(s, `plan: ${s.join(' → ')}`).toContain('IXSCAN');

describe('paged list queries are served from an index, with no in-memory sort', () => {
  const oid = '507f1f77bcf86cd799439011';

  it('songs: newest and most popular, optionally within a genre, artist or album', async () => {
    const shapes: [string, Record<string, unknown>, Record<string, 1 | -1>][] = [
      ['newest', { status: 'approved' }, { releasedAt: -1, _id: -1 }],
      ['popular', { status: 'approved' }, { playCount: -1, _id: -1 }],
      ['newest in genre', { status: 'approved', genreIds: oid }, { releasedAt: -1, _id: -1 }],
      ['popular in genre', { status: 'approved', genreIds: oid }, { playCount: -1, _id: -1 }],
      ['artist newest', { status: 'approved', artistId: oid }, { releasedAt: -1, _id: -1 }],
      ['artist popular', { status: 'approved', artistId: oid }, { playCount: -1, _id: -1 }],
    ];
    for (const [name, filter, sort] of shapes) {
      const s = await plan(Song.find(filter).sort(sort).limit(21));
      usesIndex(s);
      expect(s, `${name}: ${s.join(' → ')}`).not.toContain('SORT');
    }
  });

  it('songs: the second page (cursor) is also index-served', async () => {
    const s = await plan(Song.find({ status: 'approved', releasedAt: { $lt: new Date() } }).sort({ releasedAt: -1, _id: -1 }).limit(21));
    noMemorySort(s);
  });

  it('albums and artists', async () => {
    noMemorySort(await plan(Album.find({ status: 'approved' }).sort({ releaseDate: -1, _id: -1 }).limit(21)));
    noMemorySort(await plan(Album.find({ status: 'approved', artistId: oid }).sort({ releaseDate: -1, _id: -1 }).limit(21)));
    noMemorySort(await plan(Artist.find({ status: 'approved' }).sort({ followerCount: -1, _id: -1 }).limit(21)));
  });

  it("a user's playlists (owned or collaborated)", async () => {
    const q = Playlist.find({ $or: [{ ownerId: oid }, { 'collaborators.userId': oid }] }).sort({ updatedAt: -1, _id: -1 }).limit(21);
    const s = await plan(q);
    usesIndex(s);
    noMemorySort(s);
  });
});
