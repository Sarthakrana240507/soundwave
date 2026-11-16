/**
 * Load/latency harness. Not part of `npm test` (no *.test.ts suffix).
 *
 *   npm run perf                 # default dataset (~30k songs, 200k plays)
 *   SIZE=small npm run perf      # quick smoke (~3k songs)
 *   DURATION=15 CONCURRENCY=64 npm run perf
 *   ONLY=search npm run perf     # only scenarios whose name contains the text
 *
 * What it does: starts an in-memory MongoDB, fills it with a realistic catalogue, history and playlists, runs the REAL API server
 * as a separate process (so client and server do not share an event loop), and drives it with concurrent authenticated clients.
 *
 * Read the numbers honestly: one machine runs the load generator, the API and MongoDB together, MongoDB is the in-memory test build,
 * logging is off, and there is no network latency. They are for finding slow queries and tracking regressions, NOT capacity planning.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus, platform, release, totalmem } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import mongoose, { Types } from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

const SIZE = (process.env.SIZE ?? 'default') as 'small' | 'default';
const DURATION_S = Number(process.env.DURATION ?? 8);
const CONCURRENCY = Number(process.env.CONCURRENCY ?? 32);
const N = SIZE === 'small'
  ? { users: 300, artists: 40, albumsPerArtist: 5, songsPerAlbum: 12, history: 20_000, playlists: 300 }
  : { users: 2_000, artists: 300, albumsPerArtist: 10, songsPerAlbum: 10, history: 200_000, playlists: 2_000 };
const PORT = 4099;
const JWT_SECRET = 'perf-jwt-secret-perf-jwt-secret-perf-jwt-secret';
const STREAM_SECRET = 'perf-stream-secret-perf-stream-secret-perf-stream';
const STORAGE = join(process.cwd(), '.perf-storage');

const WORDS = ['Neon', 'Midnight', 'Ocean', 'Velvet', 'Echo', 'Aurora', 'Static', 'Harbor', 'Crimson', 'Lantern', 'Drift', 'Signal', 'Paper', 'Glass', 'Summit', 'Ember'];
const NOUNS = ['Dreams', 'Skyline', 'Waves', 'Garden', 'Machine', 'Letters', 'Tide', 'Horizon', 'Parade', 'Mirror', 'Season', 'Radio'];
const pick = <T,>(a: T[], i: number) => a[i % a.length]!;
const rnd = (n: number) => Math.floor(Math.random() * n);

async function seed(uri: string) {
  await mongoose.connect(uri);
  // Models register their indexes on import, exactly as in production.
  const m = await import('../../src/models/index.js');
  const t0 = performance.now();
  const genres = await m.Genre.insertMany(['Ambient', 'Rock', 'Jazz', 'Pop', 'Electronic', 'Folk'].map((name) => ({ name, slug: name.toLowerCase() })));
  const artists = await m.Artist.insertMany(Array.from({ length: N.artists }, (_, i) => ({ name: `${pick(WORDS, i)} ${pick(NOUNS, i * 7)} ${i}`, slug: `artist-${i}`, genres: [genres[i % genres.length]!._id], status: 'approved' })));
  const albums = await m.Album.insertMany(artists.flatMap((a, ai) => Array.from({ length: N.albumsPerArtist }, (_, k) => ({ title: `${pick(WORDS, ai + k)} ${pick(NOUNS, k * 3 + ai)}`, artistId: a._id, releaseDate: new Date(2015 + ((ai + k) % 10), k % 12, 1), status: 'approved' }))));
  const songs: Types.ObjectId[] = [];
  const songDocs = albums.flatMap((al, i) => Array.from({ length: N.songsPerAlbum }, (_, k) => ({
    _id: new Types.ObjectId(), title: `${pick(WORDS, i + k)} ${pick(NOUNS, i * 5 + k)} ${i}-${k}`, artistId: al.artistId, albumId: al._id, trackNumber: k + 1,
    genreIds: [genres[i % genres.length]!._id], durationSec: 120 + ((i * 7 + k * 13) % 200), license: 'CC0', status: 'approved', playCount: (i * 31 + k * 17) % 5000, likeCount: (i + k) % 300,
    audio: { storage: 'local', key: 'audio/perf.wav', mimeType: 'audio/wav', sizeBytes: 200_000 },
  })));
  for (let i = 0; i < songDocs.length; i += 5000) await m.Song.insertMany(songDocs.slice(i, i + 5000));
  songDocs.forEach((s) => songs.push(s._id));

  const users = await m.User.insertMany(Array.from({ length: N.users }, (_, i) => ({ firebaseUid: `perf-${i}`, email: `perf${i}@example.com`, displayName: `Perf User ${i}`, emailVerified: true, role: 'user', plan: i % 5 === 0 ? 'premium' : 'free' })));
  const userIds = users.map((u) => u._id);

  // Listening history with a taste bias, so recommendations have something real to learn from.
  const songArtist = new Map(songDocs.map((s) => [String(s._id), s.artistId]));
  const hist: object[] = [];
  const flush = async () => { if (hist.length) await m.ListeningHistory.insertMany(hist.splice(0), { ordered: false }); };
  for (let i = 0; i < N.history; i++) {
    const u = userIds[rnd(userIds.length)]!;
    const base = (Number(String(u).slice(-4).replace(/\D/g, '1')) * 97) % songs.length;
    const songId = songs[(base + rnd(400)) % songs.length]!;
    hist.push({ userId: u, songId, artistId: songArtist.get(String(songId)), listenedSec: 30 + rnd(180), completed: rnd(4) > 0, skipped: rnd(6) === 0, source: 'home', playedAt: new Date(Date.now() - rnd(60 * 86_400_000)) });
    if (hist.length >= 5000) await flush();
  }
  await flush();

  const playlists = await m.Playlist.insertMany(Array.from({ length: N.playlists }, (_, i) => ({
    name: `Playlist ${i}`, ownerId: userIds[i % userIds.length], visibility: 'public',
    items: Array.from({ length: 25 }, (_, k) => ({ songId: songs[(i * 25 + k) % songs.length], addedBy: userIds[i % userIds.length], addedAt: new Date() })),
  })));
  await m.Like.insertMany(Array.from({ length: 20_000 }, (_, i) => ({ userId: userIds[i % userIds.length], targetType: 'song', targetId: songs[(i * 13) % songs.length] })), { ordered: false }).catch(() => undefined);

  // Make sure every index finished building before measuring (otherwise we'd time index builds, not queries).
  await Promise.all((Object.values(m) as unknown as { init?: () => Promise<unknown> }[]).filter((x) => typeof x?.init === 'function').map((x) => x.init!()));
  console.log(`seeded in ${((performance.now() - t0) / 1000).toFixed(1)}s: ${songs.length} songs, ${N.users} users, ${N.history} plays, ${N.playlists} playlists`);
  return { userIds: userIds.map(String), songIds: songs.map(String), playlistIds: playlists.map((p) => String(p._id)), role: 'user' as const };
}

interface Stat { name: string; n: number; rps: number; p50: number; p95: number; p99: number; max: number; errors: number }
const pct = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;

async function run(name: string, durationS: number, concurrency: number, makeReq: (i: number) => { url: string; init?: RequestInit; ok?: (status: number) => boolean }): Promise<Stat> {
  const lat: number[] = [];
  let errors = 0;
  let i = 0;
  const deadline = performance.now() + durationS * 1000;
  const t0 = performance.now();
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (performance.now() < deadline) {
      const r = makeReq(i++);
      const s = performance.now();
      try {
        const res = await fetch(r.url, r.init);
        await res.arrayBuffer();
        if (!(r.ok ? r.ok(res.status) : res.status >= 200 && res.status < 300)) errors++;
      } catch { errors++; }
      lat.push(performance.now() - s);
    }
  }));
  const secs = (performance.now() - t0) / 1000;
  lat.sort((a, b) => a - b);
  return { name, n: lat.length, rps: Math.round(lat.length / secs), p50: pct(lat, 0.5), p95: pct(lat, 0.95), p99: pct(lat, 0.99), max: lat.at(-1) ?? 0, errors };
}

async function main() {
  mkdirSync(join(STORAGE, 'audio'), { recursive: true });
  writeFileSync(join(STORAGE, 'audio', 'perf.wav'), Buffer.alloc(200_000, 1));
  const mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri('perf');
  const data = await seed(uri);
  await mongoose.disconnect();

  const env = { ...process.env, NODE_ENV: 'production', PORT: String(PORT), MONGODB_URI: uri, JWT_ACCESS_SECRET: JWT_SECRET, STREAM_URL_SECRET: STREAM_SECRET, STORAGE_DIR: STORAGE, LOG_LEVEL: 'silent', RATE_LIMIT_PER_MINUTE: '100000000', CORS_ORIGINS: 'http://localhost:5173', API_BASE_URL: `http://127.0.0.1:${PORT}` };
  const server = spawn(process.execPath, ['--import', 'tsx', 'src/server.ts'], { env, stdio: ['ignore', 'ignore', 'inherit'] });
  const base = `http://127.0.0.1:${PORT}/api/v1`;
  try {
    for (let k = 0; k < 120; k++) {
      try { if ((await fetch(`${base}/health/ready`)).ok) break; } catch { /* not up yet */ }
      await new Promise((r) => setTimeout(r, 500));
    }
    // Sign tokens the way the server does (no identity provider involved). The signer reads its secret from this process's env.
    Object.assign(process.env, { NODE_ENV: 'production', MONGODB_URI: uri, JWT_ACCESS_SECRET: JWT_SECRET, STREAM_URL_SECRET: STREAM_SECRET, CORS_ORIGINS: 'http://localhost:5173', LOG_LEVEL: 'silent' });
    const { signAccessToken } = await import('../../src/middlewares/auth.js');
    const token = (uid: string) => ({ Authorization: `Bearer ${signAccessToken({ id: uid, role: 'user', sessionId: 'perf' })}`, 'content-type': 'application/json' });
    const tokens = data.userIds.slice(0, 200).map(token);
    const T = (i: number) => tokens[i % tokens.length]!;

    const results: Stat[] = [];
    const only = process.env.ONLY?.toLowerCase(); // e.g. ONLY=search runs just the scenarios whose name contains it
    const go = async (name: string, f: (i: number) => { url: string; init?: RequestInit; ok?: (s: number) => boolean }) => {
      if (only && !name.toLowerCase().includes(only)) return;
      process.stdout.write(`  ${name} … `);
      const r = await run(name, DURATION_S, CONCURRENCY, f);
      results.push(r);
      console.log(`${r.rps} req/s, p95 ${r.p95.toFixed(0)} ms${r.errors ? `, ${r.errors} errors` : ''}`);
    };

    console.log(`\nRunning ${DURATION_S}s per scenario at concurrency ${CONCURRENCY}`);
    await go('GET /health/ready (floor)', () => ({ url: `${base}/health/ready` }));
    await go('GET /songs (newest, page of 20)', (i) => ({ url: `${base}/songs?limit=20`, init: { headers: T(i) } }));
    await go('GET /songs?sort=popular', (i) => ({ url: `${base}/songs?sort=popular&limit=20`, init: { headers: T(i) } }));
    await go('GET /search?q=<term> (songs)', (i) => ({ url: `${base}/search?q=${encodeURIComponent(`${pick(WORDS, i)} ${pick(NOUNS, i * 3)}`)}&type=song&limit=20`, init: { headers: T(i) } }));
    await go('GET /search typo ("Nion")', (i) => ({ url: `${base}/search?q=${encodeURIComponent(['Nion', 'Midnigt', 'Oceann', 'Velvett'][i % 4]!)}&type=song&limit=20`, init: { headers: T(i) } }));
    await go('GET /recommendations', (i) => ({ url: `${base}/recommendations?limit=20`, init: { headers: T(i) } }));
    await go('GET /playlists/:id (25 tracks)', (i) => ({ url: `${base}/playlists/${data.playlistIds[i % data.playlistIds.length]}`, init: { headers: T(i) } }));
    await go('GET /library/liked-songs', (i) => ({ url: `${base}/library/liked-songs?limit=30`, init: { headers: T(i) } }));
    await go('POST /history (write)', (i) => ({ url: `${base}/history`, init: { method: 'POST', headers: T(i), body: JSON.stringify({ songId: data.songIds[rnd(data.songIds.length)], listenedSec: 45, completed: true, clientEventId: `perf-${i}-${Date.now()}` }) } }));
    await go('GET stream, Range 0-65535 (206)', (i) => ({ url: `${base}/songs/${data.songIds[i % 50]}/stream`, init: { headers: { ...T(i), range: 'bytes=0-65535' } }, ok: (s) => s === 206 }));

    const rows = results.map((r) => `| ${r.name} | ${r.rps} | ${r.p50.toFixed(1)} | ${r.p95.toFixed(1)} | ${r.p99.toFixed(1)} | ${r.max.toFixed(0)} | ${r.errors} |`);
    const md = ['| Scenario | req/s | p50 ms | p95 ms | p99 ms | max ms | errors |', '|---|---:|---:|---:|---:|---:|---:|', ...rows].join('\n');
    console.log(`\n${md}\n`);
    console.log(`machine: ${cpus()[0]?.model} × ${cpus().length}, ${(totalmem() / 2 ** 30).toFixed(0)} GB, ${platform()} ${release()}, node ${process.version}; dataset: ${SIZE}`);
    const failed = results.filter((r) => r.errors > 0);
    if (failed.length) { console.error(`\nERRORS in: ${failed.map((f) => f.name).join('; ')}`); process.exitCode = 1; }
  } finally {
    server.kill('SIGTERM');
    await mongod.stop();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
