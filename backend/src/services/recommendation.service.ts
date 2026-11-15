import { createHash } from 'node:crypto';
import { Types } from 'mongoose';
import { ActivityEvent, Artist, Follow, Genre, Like, ListeningHistory, Song } from '../models/index.js';
import { songPopulate, toSong } from './catalog.service.js';
import { libraryService } from './library.service.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
const DAY = 86_400_000;
const HISTORY_DAYS = 90;
const COLD_START_MIN_WEIGHT = 2; // roughly two full listens (or one follow) // below this we don't trust the taste profile
const MAX_PER_ARTIST = 3;

export interface Profile {
  genre: Map<string, number>;
  artist: Map<string, number>;
  /** genre weights restricted to what the user listens to in the current part of the day */
  timeGenre: Map<string, number>;
  lastPlayed: Map<string, number>; // songId -> epoch ms
  totalWeight: number;
  excluded: Set<string>; // disliked / hidden songs
  penalisedArtists: Set<string>; // artists with repeated negative feedback
  likedSongIds: Set<string>;
  seedSongIds: string[]; // strongest songs, used for collaborative filtering
}

export interface Candidate {
  id: string;
  artistId: string;
  genreIds: string[];
  playCount: number;
  skipCount: number;
  releasedAt: Date;
  sources: Set<'artist' | 'genre' | 'trending' | 'new' | 'cf' | 'related'>;
  cf: number; // 0..1
  doc: any;
}

export interface Scored {
  c: Candidate;
  score: number;
  parts: Record<'genre' | 'artist' | 'cf' | 'popularity' | 'fresh' | 'time', number>;
  reasons: string[];
}

const bucketOf = (hour: number) => (hour < 6 ? 'night' : hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening');
const add = (m: Map<string, number>, k: string, v: number) => m.set(k, (m.get(k) ?? 0) + v);
const maxOf = (m: Map<string, number>) => Math.max(1e-9, ...m.values());

/** Taste profile from decayed listening events + likes + follows (pure; easy to test). */
export function buildProfile(input: {
  events: { songId: string; artistId: string; genreIds: string[]; listenedSec: number; completed: boolean; skipped: boolean; playedAt: Date }[];
  likedSongs: { id: string; artistId: string; genreIds: string[] }[];
  followedArtists: { id: string; genreIds: string[] }[];
  negative: { songId: string; artistId?: string }[];
  now: Date;
  tzOffsetMin: number;
}): Profile {
  const p: Profile = {
    genre: new Map(), artist: new Map(), timeGenre: new Map(), lastPlayed: new Map(), totalWeight: 0,
    excluded: new Set(), penalisedArtists: new Set(), likedSongIds: new Set(), seedSongIds: [],
  };
  const currentBucket = bucketOf(new Date(input.now.getTime() + input.tzOffsetMin * 60_000).getUTCHours());
  const songW = new Map<string, number>();

  for (const e of input.events) {
    const ageDays = Math.max(0, (input.now.getTime() - e.playedAt.getTime()) / DAY);
    const decay = 0.5 ** (ageDays / 30); // half-life 30 days
    const raw = e.completed ? 1 : e.skipped ? -0.5 : Math.min(e.listenedSec / 90, 0.8);
    const w = raw * decay;
    if (w > 0) p.totalWeight += w;
    add(p.artist, e.artistId, w);
    for (const g of e.genreIds) add(p.genre, g, w / Math.max(e.genreIds.length, 1));
    add(songW, e.songId, w);
    p.lastPlayed.set(e.songId, Math.max(p.lastPlayed.get(e.songId) ?? 0, e.playedAt.getTime()));
    const b = bucketOf(new Date(e.playedAt.getTime() + input.tzOffsetMin * 60_000).getUTCHours());
    if (b === currentBucket && w > 0) for (const g of e.genreIds) add(p.timeGenre, g, w / Math.max(e.genreIds.length, 1));
  }
  for (const s of input.likedSongs) {
    p.likedSongIds.add(s.id);
    p.totalWeight += 1.5;
    add(p.artist, s.artistId, 1.5);
    for (const g of s.genreIds) add(p.genre, g, 1.5 / Math.max(s.genreIds.length, 1));
    add(songW, s.id, 1.5);
  }
  for (const a of input.followedArtists) {
    p.totalWeight += 2.5;
    add(p.artist, a.id, 2.5);
    for (const g of a.genreIds) add(p.genre, g, 1 / Math.max(a.genreIds.length, 1));
  }
  const negByArtist = new Map<string, number>();
  for (const n of input.negative) {
    p.excluded.add(n.songId);
    if (n.artistId) add(negByArtist, n.artistId, 1);
  }
  for (const [a, n] of negByArtist) if (n >= 2) p.penalisedArtists.add(a);
  p.seedSongIds = [...songW.entries()].filter(([, w]) => w > 0).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([id]) => id);
  return p;
}

export const isColdStart = (p: Profile) => p.totalWeight < COLD_START_MIN_WEIGHT;

export function scoreCandidates(cands: Candidate[], p: Profile, now: Date, hasCF: boolean): Scored[] {
  const gMax = maxOf(p.genre), aMax = maxOf(p.artist), tMax = maxOf(p.timeGenre);
  const popMax = Math.max(1, ...cands.map((c) => Math.log1p(c.playCount)));
  const cold = isColdStart(p);
  const out: Scored[] = [];

  for (const c of cands) {
    if (p.excluded.has(c.id)) continue;
    const genre = Math.max(0, Math.min(1, c.genreIds.reduce((s, g) => s + (p.genre.get(g) ?? 0), 0) / gMax));
    const artist = Math.max(0, Math.min(1, (p.artist.get(c.artistId) ?? 0) / aMax));
    const time = Math.min(1, c.genreIds.reduce((s, g) => s + (p.timeGenre.get(g) ?? 0), 0) / tMax);
    const popularity = Math.log1p(c.playCount) / popMax;
    const fresh = 0.5 ** (Math.max(0, (now.getTime() - c.releasedAt.getTime()) / DAY) / 45);
    const parts = { genre, artist, cf: c.cf, popularity, fresh, time };

    // cold start: taste signals are noise, lean on popularity + freshness
    // weights sum to 1; without collaborative data its share is redistributed to content signals
    let score = cold
      ? 0.55 * popularity + 0.3 * fresh + 0.15 * genre
      : hasCF
        ? 0.3 * genre + 0.27 * artist + 0.18 * c.cf + 0.1 * popularity + 0.08 * fresh + 0.07 * time
        : 0.36 * genre + 0.33 * artist + 0.1 * popularity + 0.1 * fresh + 0.11 * time;

    const skipRate = c.skipCount / (c.playCount + c.skipCount + 5);
    score *= 1 - 0.6 * skipRate;
    const last = p.lastPlayed.get(c.id);
    if (last !== undefined) {
      const age = now.getTime() - last;
      score *= age < DAY ? 0.4 : age < 7 * DAY ? 0.8 : 1; // repetition penalty
    }
    if (p.penalisedArtists.has(c.artistId)) score *= 0.3;
    out.push({ c, score, parts, reasons: [] });
  }
  return out.sort((a, b) => b.score - a.score);
}

/** Greedy re-rank: each already-picked song by the same artist/genre discounts later ones; hard cap per artist. */
export function diversify(scored: Scored[], limit: number): Scored[] {
  const pool = [...scored];
  const picked: Scored[] = [];
  const perArtist = new Map<string, number>();
  const perGenre = new Map<string, number>();
  while (picked.length < limit && pool.length) {
    let bestIdx = -1, best = -Infinity;
    for (let i = 0; i < pool.length; i++) {
      const s = pool[i]!;
      const n = perArtist.get(s.c.artistId) ?? 0;
      if (n >= MAX_PER_ARTIST) continue;
      const g = s.c.genreIds[0] ? perGenre.get(s.c.genreIds[0]) ?? 0 : 0;
      const adj = s.score * 0.75 ** n * 0.93 ** g;
      if (adj > best) { best = adj; bestIdx = i; }
    }
    if (bestIdx < 0) break;
    const [chosen] = pool.splice(bestIdx, 1);
    picked.push(chosen!);
    perArtist.set(chosen!.c.artistId, (perArtist.get(chosen!.c.artistId) ?? 0) + 1);
    if (chosen!.c.genreIds[0]) perGenre.set(chosen!.c.genreIds[0], (perGenre.get(chosen!.c.genreIds[0]) ?? 0) + 1);
  }
  return picked;
}

export function explain(s: Scored, names: { genre: Map<string, string>; artist: Map<string, string> }, p: Profile, cold: boolean): string[] {
  const r: string[] = [];
  const aName = names.artist.get(s.c.artistId) ?? 'this artist';
  const gName = s.c.genreIds.map((g) => names.genre.get(g)).find((n) => n && (p.genre.get(s.c.genreIds.find((x) => names.genre.get(x) === n)!) ?? 0) > 0);
  if (!cold) {
    if (s.parts.artist > 0.5) r.push(`You listen to ${aName} a lot`);
    else if (s.parts.artist > 0.15) r.push(`More from ${aName}, an artist you like`);
    if (gName && s.parts.genre > 0.3) r.push(`Because you listen to ${gName}`);
    if (s.c.cf > 0.3) r.push('Listeners with similar taste play this');
    if (s.parts.time > 0.6) r.push('Fits what you usually play around this time of day');
  }
  if (s.parts.fresh > 0.6) r.push('New release');
  if (s.parts.popularity > 0.7) r.push('Trending on SoundWave');
  if (!r.length) r.push(cold ? 'Popular on SoundWave' : 'Picked to broaden your taste');
  return r.slice(0, 3);
}

const toCandidate = (d: any): Candidate => ({
  id: String(d._id), artistId: String(d.artistId?._id ?? d.artistId), genreIds: (d.genreIds ?? []).map(String),
  playCount: d.playCount ?? 0, skipCount: d.skipCount ?? 0, releasedAt: new Date(d.releasedAt ?? 0), sources: new Set(), cf: 0, doc: d,
});

async function loadProfile(userId: string, now: Date, tzOffsetMin: number): Promise<Profile> {
  const since = new Date(now.getTime() - HISTORY_DAYS * DAY);
  const [events, likes, follows, negEvents] = await Promise.all([
    ListeningHistory.find({ userId, playedAt: { $gte: since } }).sort({ playedAt: -1 }).limit(500).lean(),
    Like.find({ userId, targetType: 'song' }).sort({ _id: -1 }).limit(200).select('targetId').lean(),
    Follow.find({ followerId: userId, targetType: 'artist' }).select('targetId').lean(),
    ActivityEvent.find({ userId, type: 'recommendation_feedback', 'meta.action': { $in: ['dislike', 'hide'] } }).select('targetId').limit(500).lean(),
  ]);
  const [likedDocs, artistDocs, negDocs] = await Promise.all([
    Song.find({ _id: { $in: likes.map((l) => l.targetId) }, status: 'approved' }).select('artistId genreIds').lean(),
    Artist.find({ _id: { $in: follows.map((f) => f.targetId) } }).select('genres').lean(),
    Song.find({ _id: { $in: negEvents.map((n) => n.targetId) } }).select('artistId').lean(),
  ]);
  return buildProfile({
    events: events.map((e) => ({ songId: String(e.songId), artistId: String(e.artistId), genreIds: e.genreIds.map(String), listenedSec: e.listenedSec, completed: e.completed, skipped: e.skipped, playedAt: e.playedAt })),
    likedSongs: likedDocs.map((s) => ({ id: String(s._id), artistId: String(s.artistId), genreIds: s.genreIds.map(String) })),
    followedArtists: artistDocs.map((a) => ({ id: String(a._id), genreIds: (a.genres ?? []).map(String) })),
    negative: negDocs.map((s) => ({ songId: String(s._id), artistId: String(s.artistId) })),
    now, tzOffsetMin,
  });
}

/** Item-based collaborative filtering: find users who share >=2 of my favourite songs, surface what else they play. */
async function collaborativeScores(userId: string, p: Profile): Promise<Map<string, number>> {
  if (p.seedSongIds.length < 2) return new Map();
  const seeds = p.seedSongIds.map((s) => new Types.ObjectId(s));
  const neighbours = await ListeningHistory.aggregate([
    { $match: { songId: { $in: seeds }, userId: { $ne: new Types.ObjectId(userId) }, skipped: false } },
    { $group: { _id: '$userId', overlap: { $addToSet: '$songId' } } },
    { $project: { overlap: { $size: '$overlap' } } },
    { $match: { overlap: { $gte: 2 } } },
    { $sort: { overlap: -1 } },
    { $limit: 30 },
  ]);
  if (neighbours.length < 3) return new Map(); // not enough data to trust CF
  const weight = new Map(neighbours.map((n) => [String(n._id), n.overlap as number]));
  const rows = await ListeningHistory.aggregate([
    { $match: { userId: { $in: neighbours.map((n) => n._id) }, skipped: false, songId: { $nin: seeds } } },
    { $group: { _id: { s: '$songId', u: '$userId' } } },
    { $group: { _id: '$_id.s', users: { $push: '$_id.u' } } },
    { $limit: 300 },
  ]);
  const raw = new Map<string, number>();
  for (const r of rows) raw.set(String(r._id), r.users.reduce((s: number, u: Types.ObjectId) => s + (weight.get(String(u)) ?? 0), 0));
  const max = Math.max(1, ...raw.values());
  return new Map([...raw].map(([k, v]) => [k, v / max]));
}

async function gatherCandidates(p: Profile, cf: Map<string, number>, now: Date, extraExclude: Set<string>) {
  const topArtists = [...p.artist].filter(([, w]) => w > 0).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([id]) => id);
  const topGenres = [...p.genre].filter(([, w]) => w > 0).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([id]) => id);
  const cfIds = [...cf.keys()].slice(0, 100);
  const base = { status: 'approved' as const };
  const [byArtist, byGenre, trending, fresh, viaCf] = await Promise.all([
    topArtists.length ? Song.find({ ...base, artistId: { $in: topArtists } }).sort({ playCount: -1 }).limit(100).populate(songPopulate).lean() : [],
    topGenres.length ? Song.find({ ...base, genreIds: { $in: topGenres } }).sort({ playCount: -1 }).limit(150).populate(songPopulate).lean() : [],
    Song.find(base).sort({ playCount: -1, _id: -1 }).limit(60).populate(songPopulate).lean(),
    Song.find({ ...base, releasedAt: { $gte: new Date(now.getTime() - 60 * DAY) } }).sort({ releasedAt: -1 }).limit(40).populate(songPopulate).lean(),
    cfIds.length ? Song.find({ ...base, _id: { $in: cfIds } }).populate(songPopulate).lean() : [],
  ]);
  const map = new Map<string, Candidate>();
  const put = (docs: any[], src: Candidate['sources'] extends Set<infer T> ? T : never) => {
    for (const d of docs) {
      const id = String(d._id);
      if (extraExclude.has(id)) continue;
      const c = map.get(id) ?? toCandidate(d);
      c.sources.add(src);
      map.set(id, c);
    }
  };
  put(byArtist, 'artist'); put(byGenre, 'genre'); put(trending, 'trending'); put(fresh, 'new'); put(viaCf, 'cf');
  for (const [id, v] of cf) { const c = map.get(id); if (c) c.cf = v; }
  return [...map.values()];
}

async function nameMaps(cands: Candidate[]) {
  const genreIds = [...new Set(cands.flatMap((c) => c.genreIds))];
  const [genres, artists] = await Promise.all([
    Genre.find({ _id: { $in: genreIds } }).select('name').lean(),
    Artist.find({ _id: { $in: [...new Set(cands.map((c) => c.artistId))] } }).select('name').lean(),
  ]);
  return { genre: new Map(genres.map((g) => [String(g._id), g.name])), artist: new Map(artists.map((a) => [String(a._id), a.name])) };
}

export const recommendationService = {
  async recommend(userId: string, opts: { limit: number; tzOffsetMin?: number; now?: Date; record?: boolean }) {
    const now = opts.now ?? new Date();
    const p = await loadProfile(userId, now, opts.tzOffsetMin ?? 0);
    const cold = isColdStart(p);
    const cf = cold ? new Map<string, number>() : await collaborativeScores(userId, p);
    const cands = await gatherCandidates(p, cf, now, p.excluded);
    const ranked = diversify(scoreCandidates(cands, p, now, cf.size > 0), opts.limit);
    const names = await nameMaps(ranked.map((r) => r.c));
    const items = ranked.map((r) => ({
      song: toSong(r.c.doc),
      score: Number(r.score.toFixed(4)),
      reasons: explain(r, names, p, cold),
      liked: p.likedSongIds.has(r.c.id),
    }));
    const strategy = cold ? 'cold_start_popular' : cf.size ? 'hybrid_content_collaborative' : 'content_based';
    if (opts.record !== false && items.length) {
      await ActivityEvent.insertMany(items.map((i) => ({
        userId, type: 'recommendation_impression', targetType: 'song', targetId: i.song.id, visibility: 'private', meta: { score: i.score, reasons: i.reasons, strategy },
      })), { ordered: false });
    }
    return { strategy, items };
  },

  /** Up to 3 genre-themed mixes (+ a discovery mix), stable for a given user and calendar day. */
  async dailyMix(userId: string, tzOffsetMin = 0, now = new Date()) {
    const p = await loadProfile(userId, now, tzOffsetMin);
    const { items, strategy } = await recommendationService.recommend(userId, { limit: 60, tzOffsetMin, now, record: false });
    const day = new Date(now.getTime() + tzOffsetMin * 60_000).toISOString().slice(0, 10);
    const genreNames = new Map((await Genre.find().select('name').lean()).map((g) => [String(g._id), g.name]));
    const topGenres = [...p.genre].filter(([, w]) => w > 0).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([g]) => g);
    const used = new Set<string>();
    const mixes: { id: string; name: string; items: typeof items }[] = [];
    const take = (pred: (i: (typeof items)[number]) => boolean) => {
      const out = items.filter((i) => !used.has(i.song.id) && pred(i)).slice(0, 15);
      out.forEach((i) => used.add(i.song.id));
      return seededShuffle(out, `${userId}:${day}`);
    };
    topGenres.forEach((g, n) => {
      const got = take((i) => i.song.genreIds.includes(g));
      if (got.length) mixes.push({ id: `mix-${n + 1}`, name: `Daily Mix ${n + 1} · ${genreNames.get(g) ?? 'Mix'}`, items: got });
    });
    const rest = take(() => true);
    if (rest.length) mixes.push({ id: `mix-${mixes.length + 1}`, name: topGenres.length ? 'Discovery Mix' : 'Daily Mix · Popular now', items: rest });
    return { date: day, strategy, mixes };
  },

  async feedback(userId: string, songId: string, action: 'like' | 'dislike' | 'hide' | 'play') {
    const song = await Song.findOne({ _id: songId, status: 'approved' }).select('_id').lean();
    if (!song) return null;
    await ActivityEvent.create({ userId, type: 'recommendation_feedback', targetType: 'song', targetId: songId, visibility: 'private', meta: { action } });
    if (action === 'like') await libraryService.like(userId, { targetType: 'song', targetId: songId });
    return { recorded: true, action };
  },
};

export function seededShuffle<T>(arr: T[], seed: string): T[] {
  const out = [...arr];
  let h = createHash('sha256').update(seed).digest().readUInt32LE(0);
  const rnd = () => ((h = (Math.imul(h, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}
