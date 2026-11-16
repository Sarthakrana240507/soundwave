import { Album, Artist, Genre, Playlist, SearchQuery, Song, User } from '../models/index.js';
import { cached } from '../utils/cache.js';
import { badRequest } from '../utils/errors.js';
import { fuzzyMatch, normalize } from '../utils/fuzzy.js';
import { songPopulate, toAlbum, toArtist, toSong } from './catalog.service.js';
import type { z } from 'zod';
import type { searchQuery } from '../validators/search.validators.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Params = z.infer<typeof searchQuery>;
type SType = 'song' | 'artist' | 'album' | 'playlist' | 'genre' | 'user';
const MAX_RESULTS = 200; // per type; deeper paging needs a real search engine
const FUZZY_POOL = 400;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

interface Spec {
  model: any;
  field: string;
  base: Record<string, unknown>;
  popularity: string | null;
  recency: string | null;
  populate?: any;
  map: (d: any) => unknown;
  select?: string;
}

const specs: Record<SType, Spec> = {
  song: { model: Song, field: 'title', base: { status: 'approved' }, popularity: 'playCount', recency: 'releasedAt', populate: songPopulate, map: (d) => toSong(d) },
  artist: { model: Artist, field: 'name', base: { status: 'approved' }, popularity: 'followerCount', recency: null, map: toArtist },
  album: { model: Album, field: 'title', base: { status: 'approved' }, popularity: 'saveCount', recency: 'releaseDate', populate: { path: 'artistId', select: 'name slug imageUrl verified' }, map: toAlbum },
  playlist: {
    model: Playlist, field: 'name', base: { visibility: 'public' }, popularity: 'followerCount', recency: 'updatedAt', select: '-history -collaborators',
    map: (d) => ({ id: String(d._id), name: d.name, description: d.description ?? null, coverUrl: d.coverUrl ?? null, trackCount: d.items?.length ?? 0, followerCount: d.followerCount, ownerId: String(d.ownerId) }),
  },
  genre: { model: Genre, field: 'name', base: {}, popularity: null, recency: null, map: (g) => ({ id: String(g._id), name: g.name, slug: g.slug, color: g.color ?? null }) },
  user: {
    model: User, field: 'displayName', base: { status: 'active', 'privacy.privateProfile': { $ne: true } }, popularity: 'followerCount', recency: null,
    select: 'displayName username avatarUrl followerCount',
    map: (u) => ({ id: String(u._id), displayName: u.displayName, username: u.username ?? null, avatarUrl: u.avatarUrl ?? null, followerCount: u.followerCount }),
  },
};

/** exact > prefix > word-prefix > substring; popularity only breaks ties so relevance is never swamped by hits. */
export function relevance(q: string, text: string): number {
  const t = normalize(text);
  if (t === q) return 100;
  if (t.startsWith(q)) return 80;
  if (t.split(' ').some((w) => w.startsWith(q))) return 60;
  if (t.includes(q)) return 40;
  return 0;
}

async function searchType(type: SType, p: Params, limit: number, offset: number) {
  const s = specs[type];
  const q = normalize(p.q);
  if (!q) return { items: [], nextOffset: null, total: 0 }; // punctuation-only input: nothing searchable, not an error
  const filter: Record<string, unknown> = { ...s.base, [s.field]: new RegExp(esc(p.q.trim()), 'i') };
  if (p.genreId && (type === 'song' || type === 'album')) filter.genreIds = p.genreId;
  if (p.artistId && (type === 'song' || type === 'album')) filter.artistId = p.artistId;

  // Candidates are scored on a THIN projection (just the fields ranking needs). Populating artist/album for up to 200 hits, and 400 more
  // for typo tolerance, to then return 20 was most of the cost of a search; only the visible page is hydrated, below.
  const rankFields = [s.field, s.popularity, s.recency].filter(Boolean).join(' ');
  const load = (f: Record<string, unknown>, n: number, sort?: Record<string, 1 | -1>) => {
    let query = s.model.find(f).select(rankFields).limit(n);
    if (sort) query = query.sort(sort);
    return query.lean() as Promise<any[]>;
  };

  const hits = await load(filter, MAX_RESULTS, s.popularity ? { [s.popularity]: -1 } : undefined);
  const scored = hits.map((d) => ({ d, score: relevance(q, d[s.field]), fuzzy: false }));

  // Typo tolerance: when exact-ish matching is thin, scan the most popular items and keep near-misses.
  if (scored.length < offset + limit && q.length >= 3) {
    const seen = new Set(hits.map((h) => String(h._id)));
    const { [s.field]: _omit, ...baseFilter } = filter;
    void _omit;
    const pool = await load(baseFilter, FUZZY_POOL, s.popularity ? { [s.popularity]: -1 } : undefined);
    for (const d of pool) {
      if (seen.has(String(d._id))) continue;
      const dist = fuzzyMatch(q, d[s.field]);
      if (dist !== null) scored.push({ d, score: 20 - dist * 5, fuzzy: true });
    }
  }

  const pop = (d: any) => (s.popularity ? Math.log1p(d[s.popularity] ?? 0) / 20 : 0);
  scored.sort((a, b) => {
    if (p.sort === 'popular') return (b.d[s.popularity ?? 'name'] ?? 0) - (a.d[s.popularity ?? 'name'] ?? 0);
    if (p.sort === 'new' && s.recency) return +new Date(b.d[s.recency]) - +new Date(a.d[s.recency]);
    return b.score + pop(b.d) - (a.score + pop(a.d));
  });
  const page = scored.slice(offset, offset + limit + 1);
  const hasMore = page.length > limit;
  const visible = page.slice(0, limit);

  // Hydrate only what the client will see, preserving the ranked order. A document deleted in the meantime is simply dropped.
  let hydrate = s.model.find({ _id: { $in: visible.map((x) => x.d._id) } });
  if (s.select) hydrate = hydrate.select(s.select);
  if (s.populate) hydrate = hydrate.populate(s.populate);
  const full = new Map((await hydrate.lean() as any[]).map((d) => [String(d._id), d]));
  const items = visible.flatMap((x) => {
    const doc = full.get(String(x.d._id));
    return doc ? [{ ...(s.map(doc) as object), ...(x.fuzzy ? { fuzzyMatch: true } : {}) }] : [];
  });
  return { items, nextOffset: hasMore ? offset + limit : null, total: scored.length };
}

const decodeOffset = (c?: string) => {
  if (!c) return 0;
  const n = /^[A-Za-z0-9_-]{1,8}$/.test(c) ? Number(Buffer.from(c, 'base64url').toString()) : NaN;
  if (!Number.isInteger(n) || n < 0 || n > MAX_RESULTS) throw badRequest('Invalid cursor');
  return n;
};

export const searchService = {
  async search(userId: string, p: Params) {
    let result: Record<string, unknown>;
    let meta: { nextCursor: string | null; limit: number } | undefined;
    let total: number;
    if (p.type === 'all') {
      const each = p.limit ?? 5;
      const entries = await Promise.all((Object.keys(specs) as SType[]).map(async (t) => [t, await searchType(t, p, each, 0)] as const));
      result = Object.fromEntries(entries.map(([t, r]) => [`${t}s`, r.items]));
      total = entries.reduce((n, [, r]) => n + r.total, 0);
    } else {
      const limit = p.limit ?? 20;
      const r = await searchType(p.type, p, limit, decodeOffset(p.cursor));
      result = { [`${p.type}s`]: r.items };
      total = r.total;
      meta = { nextCursor: r.nextOffset === null ? null : Buffer.from(String(r.nextOffset)).toString('base64url'), limit };
    }
    if (p.save) await searchService.saveQuery(userId, p.q, total);
    return { data: result, meta };
  },

  async saveQuery(userId: string, q: string, resultCount: number) {
    const norm = normalize(q).slice(0, 100);
    if (!norm) return;
    await SearchQuery.deleteMany({ userId, q: norm }); // keep recents unique, newest first
    await SearchQuery.create({ userId, q: norm, resultCount });
  },

  async suggestions(userId: string, raw: string) {
    const q = normalize(raw);
    if (!q) return [];
    const prefix = new RegExp(`(^|\\s)${esc(q)}`, 'i');
    const [recent, songs, artists, albums, playlists] = await Promise.all([
      SearchQuery.find({ userId, q: new RegExp(`^${esc(q)}`) }).sort({ createdAt: -1 }).limit(3).lean(),
      Song.find({ status: 'approved', title: prefix }).sort({ playCount: -1 }).limit(4).select('title').lean(),
      Artist.find({ status: 'approved', name: prefix }).sort({ followerCount: -1 }).limit(3).select('name').lean(),
      Album.find({ status: 'approved', title: prefix }).sort({ saveCount: -1 }).limit(2).select('title').lean(),
      Playlist.find({ visibility: 'public', name: prefix }).sort({ followerCount: -1 }).limit(2).select('name').lean(),
    ]);
    const out: { text: string; kind: string; id?: string }[] = [
      ...recent.map((r) => ({ text: r.q, kind: 'recent' })),
      ...artists.map((a) => ({ text: a.name, kind: 'artist', id: String(a._id) })),
      ...songs.map((s) => ({ text: s.title, kind: 'song', id: String(s._id) })),
      ...albums.map((a) => ({ text: a.title, kind: 'album', id: String(a._id) })),
      ...playlists.map((p) => ({ text: p.name, kind: 'playlist', id: String(p._id) })),
    ];
    const seen = new Set<string>();
    return out.filter((s) => !seen.has(`${s.kind}:${normalize(s.text)}`) && seen.add(`${s.kind}:${normalize(s.text)}`)).slice(0, 8);
  },

  async recent(userId: string) {
    return (await SearchQuery.find({ userId }).sort({ createdAt: -1 }).limit(10).lean()).map((r) => r.q);
  },
  async clearRecent(userId: string) {
    return { deleted: (await SearchQuery.deleteMany({ userId })).deletedCount };
  },

  /** Trending = distinct users searching a query in the last 7 days (so one person spamming can't trend a term). */
  trending: (limit = 10) => cached(`trending:${limit}`, 60, () => searchService.loadTrending(limit)),

  async loadTrending(limit = 10) {
    const since = new Date(Date.now() - 7 * 86_400_000);
    const rows = await SearchQuery.aggregate([
      { $match: { createdAt: { $gte: since } } },
      { $group: { _id: '$q', users: { $addToSet: '$userId' }, last: { $max: '$createdAt' } } },
      { $project: { users: { $size: '$users' }, last: 1 } },
      { $sort: { users: -1, last: -1 } },
      { $limit: limit },
    ]);
    return rows.map((r) => ({ query: r._id as string, searchers: r.users as number }));
  },
};
