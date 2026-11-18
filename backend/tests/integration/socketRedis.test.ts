import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { io as connect, type Socket } from 'socket.io-client';
import request from 'supertest';
import type { Server as IoServer } from 'socket.io';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { closeRedis, getRedis } from '../../src/config/redis.js';
import { env } from '../../src/config/env.js';
import { RoomParticipant } from '../../src/models/index.js';
import { setIo } from '../../src/socket/emitter.js';
import { attachSocket } from '../../src/socket/index.js';
import { makeCatalog, makeSong, makeUser } from '../helpers/catalog.js';
import { clearTestDb, startTestDb, stopTestDb } from '../helpers/db.js';

/**
 * Two API instances (two Socket.IO servers) sharing one REAL Redis, with the host on one and the listener on the other. This is
 * what the Redis adapter exists for: rooms must work no matter which instance a user's socket landed on.
 * Skipped when no redis-server binary is installed (CI installs one).
 */
let hasRedis = true;
try { execFileSync('redis-server', ['--version'], { stdio: 'ignore' }); } catch { hasRedis = false; }

const PORT = 6392;
let proc: ChildProcess | null = null;
const mutableEnv = env as unknown as Record<string, string | undefined>;
const app = createApp();
const servers: { http: HttpServer; io: IoServer; url: string }[] = [];
const clients: Socket[] = [];

async function startServer() {
  const http = createServer(app);
  const io = await attachSocket(http);
  await new Promise<void>((r) => http.listen(0, '127.0.0.1', r));
  servers.push({ http, io, url: `http://127.0.0.1:${(http.address() as AddressInfo).port}` });
}
const open = (u: { auth: Record<string, string> }, server: number) =>
  new Promise<Socket>((resolve, reject) => {
    const s = connect(servers[server]!.url, { auth: { token: u.auth.Authorization!.slice(7) }, transports: ['websocket'], reconnection: false, forceNew: true });
    clients.push(s);
    s.on('connect', () => resolve(s));
    s.on('connect_error', reject);
  });
type Res = { ok: boolean; data?: any; error?: { code: string } }; // eslint-disable-line @typescript-eslint/no-explicit-any
const call = (s: Socket, ev: string, payload: unknown) => new Promise<Res>((r) => s.emit(ev, payload, r));
const waitFor = <T>(s: Socket, ev: string, pred: (p: T) => boolean = () => true, ms = 3000) => new Promise<T>((res, rej) => {
  const t = setTimeout(() => { s.off(ev, h); rej(new Error(`timeout waiting for ${ev}`)); }, ms);
  const h = (p: T) => { if (pred(p)) { clearTimeout(t); s.off(ev, h); res(p); } };
  s.on(ev, h);
});
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe.skipIf(!hasRedis)('rooms across two API instances sharing Redis', () => {
  beforeAll(async () => {
    await startTestDb();
    proc = spawn('redis-server', ['--port', String(PORT), '--save', '', '--appendonly', 'no'], { stdio: 'ignore' });
    for (let i = 0; i < 50; i++) {
      try { execFileSync('redis-cli', ['-p', String(PORT), 'ping'], { stdio: 'pipe' }); break; } catch { await sleep(100); }
    }
    mutableEnv.REDIS_URL = `redis://127.0.0.1:${PORT}`;
    // NOTE: deliberately NOT waiting for the client to be ready: servers start right after the client is created, as in server.ts.
    await startServer();
    await startServer();
  });
  afterAll(async () => {
    setIo(null);
    for (const s of servers) { await s.io.close(); }
    await closeRedis();
    mutableEnv.REDIS_URL = undefined;
    proc?.kill('SIGKILL');
    await stopTestDb();
  });
  beforeEach(clearTestDb);
  afterEach(() => { clients.splice(0).forEach((c) => c.disconnect()); });

  async function world() {
    const cat = await makeCatalog();
    const song = await makeSong(cat.artist._id, { durationSec: 200 });
    const host = await makeUser('user', { plan: 'premium' });
    const guest = await makeUser();
    const code = (await request(app).post('/api/v1/rooms').set(host.auth).send({ name: 'Cross-instance' })).body.data.code as string;
    const hostSock = await open(host, 0); // host lands on instance 0
    const guestSock = await open(guest, 1); // listener lands on instance 1
    return { song, host, guest, code, hostSock, guestSock };
  }

  it('a listener on instance B sees the host on instance A: presence, queue and playback all cross instances', async () => {
    const { song, code, hostSock, guestSock } = await world();
    expect((await call(hostSock, 'room:join', { code })).ok).toBe(true);
    const sawGuest = waitFor<{ userId: string; online: boolean }[]>(hostSock, 'room:participants', (p) => p.filter((x) => x.online).length === 2);
    expect((await call(guestSock, 'room:join', { code })).ok).toBe(true);
    await sawGuest; // host (instance 0) was told about a join that happened on instance 1

    const hostSeesQueue = waitFor<any>(hostSock, 'room:state', (s) => s.queue.length === 1); // eslint-disable-line @typescript-eslint/no-explicit-any
    expect((await call(guestSock, 'queue:add', { code, songId: String(song._id) })).ok).toBe(true);
    expect((await hostSeesQueue).queue[0].song.title).toBe(song.title);

    const guestSeesPlay = waitFor<any>(guestSock, 'room:state', (s) => s.playback.isPlaying === true); // eslint-disable-line @typescript-eslint/no-explicit-any
    expect((await call(hostSock, 'playback:control', { code, action: 'play' })).ok).toBe(true);
    expect((await guestSeesPlay).playback.song.id).toBe(String(song._id));
  });

  it('only the host controls playback, even when the request arrives on a different instance than the host', async () => {
    const { code, hostSock, guestSock } = await world();
    await call(hostSock, 'room:join', { code });
    await call(guestSock, 'room:join', { code });
    const res = await call(guestSock, 'playback:control', { code, action: 'pause' });
    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe('FORBIDDEN');
  });

  it('a user with sockets on two instances stays online until the LAST one leaves (presence spans instances)', async () => {
    const { guest, code, hostSock, guestSock } = await world();
    await call(hostSock, 'room:join', { code });
    await call(guestSock, 'room:join', { code });
    const second = await open(guest, 0); // same user, second device, other instance
    await call(second, 'room:join', { code });

    guestSock.disconnect(); // instance 1 socket goes away; the instance 0 socket remains
    await sleep(400);
    expect(await RoomParticipant.countDocuments({ userId: guest.user._id, online: true })).toBe(1);

    second.disconnect();
    await sleep(400);
    expect(await RoomParticipant.countDocuments({ userId: guest.user._id, online: true })).toBe(0);
  });

  it('the shared Redis is in use (adapter subscribed), not a coincidence of one process', async () => {
    const { code, hostSock } = await world();
    await call(hostSock, 'room:join', { code });
    const subs = execFileSync('redis-cli', ['-p', String(PORT), 'pubsub', 'channels', '*'], { encoding: 'utf8' });
    expect(subs.length).toBeGreaterThan(0);
    expect(getRedis()).not.toBeNull();
  });
});
