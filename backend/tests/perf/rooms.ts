/**
 * Real-time load harness for listening rooms. Not part of `npm test`.
 *
 *   npm run perf:rooms                         # 20 rooms × (1 host + 10 listeners) = 220 sockets, 10 s of host controls
 *   ROOMS=50 LISTENERS=19 DURATION=15 npm run perf:rooms     # 1,000 sockets (a room holds at most 20 people by default)
 *   CYCLES=5 ROOMS=50 LISTENERS=19 DURATION=8 npm run perf:rooms   # repeat on one server and watch idle memory between cycles
 *
 * It starts an in-memory MongoDB and the REAL API as a separate process, connects real Socket.IO clients over WebSocket, has each
 * host send play/pause/seek controls (one in flight per room, 250 ms apart), and measures how long each state update takes to reach
 * every listener, and whether every listener received every update. Exits non-zero on any lost update or error.
 *
 * Read the numbers honestly: load generator, API and MongoDB share one machine; one API process; no network latency; a single Redis-less
 * instance (so this does not exercise the cross-instance adapter). It finds regressions and gross problems; it is NOT capacity planning.
 */
import { execFileSync, spawn } from 'node:child_process';
import { cpus, platform, release, totalmem } from 'node:os';
import { performance } from 'node:perf_hooks';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { io as connect, type Socket } from 'socket.io-client';

const ROOMS = Number(process.env.ROOMS ?? 20);
const LISTENERS = Math.min(Number(process.env.LISTENERS ?? 10), 19);
const DURATION_S = Number(process.env.DURATION ?? 10);
const CYCLES = Math.max(1, Number(process.env.CYCLES ?? 1)); // connect → storm → disconnect, repeated on the same server (a crude soak)
const PORT = 4098;
const JWT_SECRET = 'perf-jwt-secret-perf-jwt-secret-perf-jwt-secret';
const base = `http://127.0.0.1:${PORT}`;

const pct = (sorted: number[], p: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]! : 0);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Ack = { ok: boolean; data?: any; error?: { code: string; message: string } }; // eslint-disable-line @typescript-eslint/no-explicit-any
const call = (s: Socket, ev: string, payload: unknown) => new Promise<Ack>((res) => {
  const t = setTimeout(() => res({ ok: false, error: { code: 'TIMEOUT', message: ev } }), 10_000);
  s.emit(ev, payload, (a: Ack) => { clearTimeout(t); res(a); });
});

async function main() {
  const mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri('perfrooms');
  await mongoose.connect(uri);
  const m = await import('../../src/models/index.js');
  const total = ROOMS * (1 + LISTENERS);
  const users = await m.User.insertMany(Array.from({ length: total }, (_, i) => ({
    firebaseUid: `rl-${i}`, email: `rl${i}@example.com`, displayName: `RL ${i}`, emailVerified: true, role: 'user', plan: i < ROOMS ? 'premium' : 'free',
  })));
  const artist = await m.Artist.create({ name: 'Load Artist', slug: 'load-artist', status: 'approved' });
  const songs = await m.Song.insertMany(Array.from({ length: 3 }, (_, i) => ({ title: `Load ${i}`, artistId: artist._id, durationSec: 240, license: 'CC0', status: 'approved', audio: { storage: 'local', key: 'audio/none.wav', mimeType: 'audio/wav', sizeBytes: 1 } })));
  await mongoose.disconnect();

  const { REDIS_URL: _ignored, ...parentEnv } = process.env; // never inherit a developer's Redis: this measures one instance
  void _ignored;
  const env = { ...parentEnv, NODE_ENV: 'production', PORT: String(PORT), MONGODB_URI: uri, JWT_ACCESS_SECRET: JWT_SECRET, STREAM_URL_SECRET: 'perf-stream-secret-perf-stream-secret-perf-stream', LOG_LEVEL: 'silent', RATE_LIMIT_PER_MINUTE: '100000000', CORS_ORIGINS: 'http://localhost:5173', API_BASE_URL: base };
  const server = spawn(process.execPath, ['--import', 'tsx', 'src/server.ts'], { env, stdio: ['ignore', 'ignore', 'inherit'] });
  const sockets: Socket[] = [];
  try {
    for (let k = 0; k < 120; k++) {
      try { if ((await fetch(`${base}/api/v1/health/ready`)).ok) break; } catch { /* not up yet */ }
      await sleep(500);
    }
    Object.assign(process.env, { NODE_ENV: 'production', MONGODB_URI: uri, JWT_ACCESS_SECRET: JWT_SECRET, STREAM_URL_SECRET: env.STREAM_URL_SECRET, CORS_ORIGINS: 'http://localhost:5173', LOG_LEVEL: 'silent' });
    const { signAccessToken } = await import('../../src/middlewares/auth.js');
    const token = (i: number) => signAccessToken({ id: String(users[i]!._id), role: 'user', sessionId: 'perf' });

    // 1. hosts create rooms over REST
    const codes: string[] = [];
    for (let r = 0; r < ROOMS; r++) {
      const res = await fetch(`${base}/api/v1/rooms`, { method: 'POST', headers: { authorization: `Bearer ${token(r)}`, 'content-type': 'application/json' }, body: JSON.stringify({ name: `Load room ${r}` }) });
      if (!res.ok) throw new Error(`room create failed: ${res.status}`);
      codes.push(((await res.json()) as { data: { code: string } }).data.code);
    }

    const idleRss: number[] = [];
    for (let cycle = 1; cycle <= CYCLES; cycle++) {
      console.log(`\n=== cycle ${cycle} of ${CYCLES} ===`);
      // 2. everyone connects over WebSocket
      let errors = 0;
      const why: Record<string, number> = {};
      const bad = (what: string) => { errors++; why[what] = (why[what] ?? 0) + 1; };
      const open = (i: number) => new Promise<Socket>((resolve, reject) => {
        const s = connect(base, { auth: { token: token(i) }, transports: ['websocket'], reconnection: false, forceNew: true });
        s.on('connect_error', (e) => { bad(`connect_error: ${e.message}`); reject(e); });
        s.on('disconnect', (reason) => { if (reason !== 'io client disconnect') bad(`disconnect: ${reason}`); });
        s.on('connect', () => resolve(s));
      });
      const tConn = performance.now();
      const all: Socket[] = [];
      for (let i = 0; i < total; i += 50) all.push(...(await Promise.all(Array.from({ length: Math.min(50, total - i) }, (_, k) => open(i + k)))));
      sockets.push(...all);
      const connectMs = performance.now() - tConn;
      const hostSock = (r: number) => all[r]!;
      const listenerSock = (r: number, l: number) => all[ROOMS + r * LISTENERS + l]!;

      // 3. join (listeners first, host last)
      const joinLat: number[] = [];
      const join = async (s: Socket, code: string) => { const t = performance.now(); const a = await call(s, 'room:join', { code }); joinLat.push(performance.now() - t); if (!a.ok) bad(`join: ${a.error?.code}`); };
      await Promise.all(Array.from({ length: ROOMS }, async (_, r) => { for (let l = 0; l < LISTENERS; l++) await join(listenerSock(r, l), codes[r]!); await join(hostSock(r), codes[r]!); }));

      // 4. the storm: each host sends one control at a time; every listener records when each new revision reaches it
      const sendAt: number[] = new Array(ROOMS).fill(0);
      const sentRevs: Set<number>[] = Array.from({ length: ROOMS }, () => new Set<number>());
      const got: Set<number>[][] = Array.from({ length: ROOMS }, () => Array.from({ length: LISTENERS }, () => new Set<number>()));
      const fan: number[] = [];
      let storm = false;
      for (let r = 0; r < ROOMS; r++) for (let l = 0; l < LISTENERS; l++) {
        listenerSock(r, l).on('room:state', (st: { playback: { revision: number } }) => {
          if (!storm) return;
          const rev = st.playback.revision;
          if (got[r]![l]!.has(rev)) return;
          got[r]![l]!.add(rev);
          fan.push(performance.now() - sendAt[r]!);
        });
      }
      storm = true;
      const ctlLat: number[] = [];
      const end = performance.now() + DURATION_S * 1000;
      const rssBefore = Number(execFileSync('ps', ['-o', 'rss=', '-p', String(server.pid)]).toString().trim()) / 1024;
      await Promise.all(Array.from({ length: ROOMS }, async (_, r) => {
        const actions: object[] = [{ action: 'track', songId: String(songs[r % songs.length]!._id) }, { action: 'play', positionMs: 1000 }, { action: 'seek', positionMs: 30_000 }, { action: 'pause' }]; // a room needs a track before it can play
        for (let n = 0; performance.now() < end; n++) {
          sendAt[r] = performance.now();
          const a = await call(hostSock(r), 'playback:control', { code: codes[r], ...actions[n % actions.length]! });
          ctlLat.push(performance.now() - sendAt[r]!);
          if (a.ok) sentRevs[r]!.add(a.data.revision); else bad(`control ${(actions[n % actions.length] as { action: string }).action}: ${a.error?.code}`);
          await sleep(250);
        }
      }));
      await sleep(500); // let the last broadcasts land
      const rssAfter = Number(execFileSync('ps', ['-o', 'rss=', '-p', String(server.pid)]).toString().trim()) / 1024;

      // after everyone leaves, does memory come back down? (a leak would stay high; garbage just waits for a collection)
      all.forEach((x) => x.disconnect());
      await sleep(6000);
      const rssIdle = Number(execFileSync('ps', ['-o', 'rss=', '-p', String(server.pid)]).toString().trim()) / 1024;

      // 5. report
      let expected = 0; let received = 0; let missing = 0;
      for (let r = 0; r < ROOMS; r++) for (let l = 0; l < LISTENERS; l++) {
        for (const rev of sentRevs[r]!) { expected++; if (got[r]![l]!.has(rev)) received++; else missing++; }
      }
      fan.sort((a, b) => a - b); ctlLat.sort((a, b) => a - b); joinLat.sort((a, b) => a - b);
      const f = (n: number) => n.toFixed(1);
      const delivered = expected ? (received / expected) * 100 : 0;
      console.log(`\nMachine: ${cpus()[0]?.model} (${cpus().length} cores), ${(totalmem() / 2 ** 30).toFixed(0)} GB, ${platform()} ${release()}, Node ${process.version}`);
      console.log(`Rooms ${ROOMS} × (1 host + ${LISTENERS} listeners) = ${total} WebSocket clients, ${DURATION_S}s of controls (one in flight per room, 250 ms apart)\n`);
      console.log(`connect ${total} sockets : ${f(connectMs)} ms total`);
      console.log(`room:join ack          : p50 ${f(pct(joinLat, 0.5))} · p95 ${f(pct(joinLat, 0.95))} · max ${f(joinLat.at(-1) ?? 0)} ms (n=${joinLat.length})`);
      console.log(`playback:control ack   : p50 ${f(pct(ctlLat, 0.5))} · p95 ${f(pct(ctlLat, 0.95))} · p99 ${f(pct(ctlLat, 0.99))} · max ${f(ctlLat.at(-1) ?? 0)} ms (n=${ctlLat.length})`);
      console.log(`state reaches listener : p50 ${f(pct(fan, 0.5))} · p95 ${f(pct(fan, 0.95))} · p99 ${f(pct(fan, 0.99))} · max ${f(fan.at(-1) ?? 0)} ms (n=${fan.length})`);
      console.log(`delivery               : ${received}/${expected} updates received (${delivered.toFixed(3)} %), ${missing} missing`);
      console.log(`server memory (RSS)    : ${f(rssBefore)} MB before the storm, ${f(rssAfter)} MB after, ${f(rssIdle)} MB 6 s after every socket disconnected`);
      console.log(`errors                 : ${errors}${errors ? ' ' + JSON.stringify(why) : ''}`);
      if (errors || missing || !expected) { console.error('\nFAILED: lost updates, errors, or nothing was sent'); process.exitCode = 1; }
      idleRss.push(rssIdle);
    }
    if (CYCLES > 1) {
      console.log(`\nidle server memory after each cycle (MB): ${idleRss.map((x) => x.toFixed(0)).join(' → ')}`);
      console.log('A leak keeps climbing cycle after cycle; garbage that has not been collected levels off.');
    }
  } finally {
    sockets.forEach((s) => s.disconnect());
    server.kill('SIGTERM');
    await mongod.stop();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
