import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { io as connect, type Socket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { ListeningRoom, Notification, RoomParticipant, User } from '../../src/models/index.js';
import { currentPositionMs } from '../../src/services/room.service.js';
import { attachSocket } from '../../src/socket/index.js';
import { setIo } from '../../src/socket/emitter.js';
import type { Server as IoServer } from 'socket.io';
import { clearTestDb, startTestDb, stopTestDb } from '../helpers/db.js';
import { makeCatalog, makeSong, makeUser } from '../helpers/catalog.js';

const app = createApp();
let http: HttpServer;
let ioServer: IoServer;
let url: string;
const clients: Socket[] = [];

beforeAll(async () => {
  await startTestDb();
  http = createServer(app);
  ioServer = await attachSocket(http);
  await new Promise<void>((r) => http.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
});
afterAll(async () => {
  setIo(null);
  await ioServer.close();
  await stopTestDb();
});
beforeEach(clearTestDb);
afterEach(() => { clients.splice(0).forEach((c) => c.disconnect()); });

const token = (u: { auth: Record<string, string> }) => u.auth.Authorization!.slice(7);
const open = (u: { auth: Record<string, string> }) =>
  new Promise<Socket>((resolve, reject) => {
    const s = connect(url, { auth: { token: token(u) }, transports: ['websocket'], reconnection: false, forceNew: true });
    clients.push(s);
    s.on('connect', () => resolve(s));
    s.on('connect_error', reject);
  });
type Res = { ok: boolean; data?: any; error?: { code: string; message: string } }; // eslint-disable-line @typescript-eslint/no-explicit-any
const call = (s: Socket, ev: string, payload: unknown = {}) => new Promise<Res>((r) => s.emit(ev, payload, r));
const next = <T = any>(s: Socket, ev: string, ms = 2000) => new Promise<T>((res, rej) => { // eslint-disable-line @typescript-eslint/no-explicit-any
  const t = setTimeout(() => rej(new Error(`timeout waiting for ${ev}`)), ms);
  s.once(ev, (p) => { clearTimeout(t); res(p); });
});
/** Resolve on the first `room:state` matching the predicate (earlier broadcasts may still be in flight). */
const nextState = (s: Socket, pred: (st: any) => boolean, ms = 2000) => new Promise<any>((res, rej) => { // eslint-disable-line @typescript-eslint/no-explicit-any
  const t = setTimeout(() => { s.off('room:state', h); rej(new Error('timeout waiting for matching room:state')); }, ms);
  const h = (st: unknown) => { if (pred(st)) { clearTimeout(t); s.off('room:state', h); res(st); } };
  s.on('room:state', h);
});
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function world() {
  const cat = await makeCatalog();
  const songs = await Promise.all([1, 2, 3].map(() => makeSong(cat.artist._id, { durationSec: 200 })));
  const host = await makeUser('user', { plan: 'premium' });
  const guest = await makeUser();
  const created = await request(app).post('/api/v1/rooms').set(host.auth).send({ name: 'Friday Jam' });
  return { cat, songs, host, guest, code: created.body.data.code as string };
}
const ctl = (s: Socket, code: string, body: object) => call(s, 'playback:control', { code, ...body });

describe('room REST', () => {
  it('only entitled users can host; codes are unambiguous 6 chars', async () => {
    const free = await makeUser();
    const r = await request(app).post('/api/v1/rooms').set(free.auth).send({ name: 'x' });
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('PREMIUM_REQUIRED');
    const { code } = await world();
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
  });

  it('non-members see only limited info; members see the full state', async () => {
    const { host, guest, code } = await world();
    const peek = await request(app).get(`/api/v1/rooms/${code}`).set(guest.auth);
    expect(peek.body.data).toMatchObject({ name: 'Friday Jam', member: false, participantCount: 1 });
    expect(peek.body.data.queue).toBeUndefined();
    expect((await request(app).get(`/api/v1/rooms/${code}`).set(host.auth)).body.data.member).toBe(true);
    expect((await request(app).get('/api/v1/rooms/ZZZZZZ').set(host.auth)).status).toBe(404);
    expect((await request(app).get('/api/v1/rooms/bad').set(host.auth)).status).toBe(400);
  });

  it('invites notify once; only the host can invite or close', async () => {
    const { host, guest, code } = await world();
    const inv = () => request(app).post(`/api/v1/rooms/${code}/invite`).set(host.auth).send({ userId: String(guest.user._id) });
    await inv().expect(200); await inv().expect(200);
    expect(await Notification.countDocuments({ userId: guest.user._id })).toBe(1);
    expect((await request(app).post(`/api/v1/rooms/${code}/invite`).set(guest.auth).send({ userId: String(host.user._id) })).status).toBe(403);
    expect((await request(app).delete(`/api/v1/rooms/${code}`).set(guest.auth)).status).toBe(403);
    await request(app).delete(`/api/v1/rooms/${code}`).set(host.auth).expect(200);
    expect((await request(app).get('/api/v1/rooms').set(host.auth)).body.data).toEqual([]);
  });
});

describe('socket auth', () => {
  it('rejects connections without a valid token or for suspended users', async () => {
    const u = await makeUser();
    await expect(new Promise((_, rej) => { const s = connect(url, { transports: ['websocket'], reconnection: false, forceNew: true }); clients.push(s); s.on('connect_error', rej); })).rejects.toThrow(/UNAUTHORIZED/);
    await expect(new Promise((_, rej) => { const s = connect(url, { auth: { token: 'garbage' }, transports: ['websocket'], reconnection: false, forceNew: true }); clients.push(s); s.on('connect_error', rej); })).rejects.toThrow(/UNAUTHORIZED/);
    await User.updateOne({ _id: u.user._id }, { status: 'suspended' });
    await expect(open(u)).rejects.toThrow(/UNAUTHORIZED/);
  });

  it('answers time:sync with the server clock', async () => {
    const u = await makeUser();
    const s = await open(u);
    const before = Date.now();
    const r = await call(s, 'time:sync');
    expect(r.data.serverTime).toBeGreaterThanOrEqual(before);
    expect(r.data.serverTime).toBeLessThanOrEqual(Date.now());
  });
});

describe('synchronised playback', () => {
  it('join returns a snapshot and notifies others; unknown/closed/invalid rooms error cleanly', async () => {
    const { host, guest, code } = await world();
    const h = await open(host); const g = await open(guest);
    expect((await call(h, 'room:join', { code })).data.participants).toHaveLength(1);
    const heard = next(h, 'room:participants');
    const j = await call(g, 'room:join', { code });
    expect(j.ok).toBe(true);
    expect((await heard).map((p: { displayName: string }) => p.displayName).sort()).toEqual([host.user.displayName, guest.user.displayName].sort());
    expect((await call(g, 'room:join', { code: 'ZZZZZZ' })).error?.code).toBe('NOT_FOUND');
    expect((await call(g, 'room:join', { code: 'nope' })).error?.code).toBe('VALIDATION_ERROR');
    expect((await call(g, 'room:join', undefined)).error?.code).toBe('VALIDATION_ERROR');
  });

  it('only the host controls transport; everyone gets the authoritative state with a revision', async () => {
    const { host, guest, songs, code } = await world();
    const h = await open(host); const g = await open(guest);
    await call(h, 'room:join', { code }); await call(g, 'room:join', { code });

    expect((await ctl(g, code, { action: 'play' })).error?.code).toBe('FORBIDDEN');
    expect((await ctl(h, code, { action: 'play' })).error?.message).toMatch(/queue/i); // nothing to play yet

    expect((await call(g, 'queue:add', { code, songId: String(songs[0]!._id) })).ok).toBe(true); // any member can queue
    expect((await call(h, 'queue:add', { code, songId: String(songs[1]!._id) })).data.queueLength).toBe(2);

    const seen = nextState(g, (st) => st.playback.isPlaying);
    const r = await ctl(h, code, { action: 'play' });
    expect(r.ok).toBe(true);
    const st = await seen;
    expect(st.playback).toMatchObject({ isPlaying: true, positionMs: 0 });
    expect(st.playback.song.id).toBe(String(songs[0]!._id));
    expect(st.queue).toHaveLength(1); // started track left the queue
    expect(typeof st.serverTime).toBe('number');
    expect(st.playback.revision).toBeGreaterThan(0);
  });

  it('derives position from server time; clamps seeks; ignores client-supplied timestamps', async () => {
    const { host, songs, code } = await world();
    const h = await open(host);
    await call(h, 'room:join', { code });
    await ctl(h, code, { action: 'track', songId: String(songs[0]!._id) });
    await sleep(250);
    const paused = await ctl(h, code, { action: 'pause' }); // no client position: server computes it
    expect(paused.ok).toBe(true);
    const snap = (await request(app).get(`/api/v1/rooms/${code}`).set(host.auth)).body.data;
    expect(snap.playback.isPlaying).toBe(false);
    expect(snap.playback.positionMs).toBeGreaterThanOrEqual(200);
    expect(snap.playback.positionMs).toBeLessThan(1500);

    await ctl(h, code, { action: 'seek', positionMs: 10 * 60_000 }); // beyond the 200s song
    expect((await request(app).get(`/api/v1/rooms/${code}`).set(host.auth)).body.data.playback.positionMs).toBe(200_000);
    const sneaky = await call(h, 'playback:control', { code, action: 'seek', positionMs: 5, updatedAtServer: '1999-01-01' });
    expect(sneaky.ok).toBe(true);
    expect(new Date((await request(app).get(`/api/v1/rooms/${code}`).set(host.auth)).body.data.playback.updatedAtServer).getFullYear()).toBeGreaterThan(2020);
  });

  it('validates control payloads', async () => {
    const { host, code } = await world();
    const h = await open(host);
    await call(h, 'room:join', { code });
    for (const bad of [{ action: 'explode' }, { action: 'seek' }, { action: 'seek', positionMs: -5 }, { action: 'seek', positionMs: 'x' }, { action: 'track', songId: 'nope' }]) {
      expect((await ctl(h, code, bad)).error?.code, JSON.stringify(bad)).toBe('VALIDATION_ERROR');
    }
  });

  it('next advances the queue; empty queue stops playback', async () => {
    const { host, songs, code } = await world();
    const h = await open(host);
    await call(h, 'room:join', { code });
    await call(h, 'queue:add', { code, songId: String(songs[0]!._id) });
    await call(h, 'queue:add', { code, songId: String(songs[1]!._id) });
    await ctl(h, code, { action: 'play' });
    const n1 = await ctl(h, code, { action: 'next' });
    expect(n1.ok).toBe(true);
    let snap = (await request(app).get(`/api/v1/rooms/${code}`).set(host.auth)).body.data;
    expect(snap.playback.song.id).toBe(String(songs[1]!._id));
    await ctl(h, code, { action: 'next' });
    snap = (await request(app).get(`/api/v1/rooms/${code}`).set(host.auth)).body.data;
    expect(snap.playback).toMatchObject({ song: null, isPlaying: false });
  });

  it('queue removal: host or the adder only; non-members cannot queue', async () => {
    const { host, guest, songs, code } = await world();
    const other = await makeUser();
    const h = await open(host); const g = await open(guest); const o = await open(other);
    await call(h, 'room:join', { code }); await call(g, 'room:join', { code });
    await call(h, 'queue:add', { code, songId: String(songs[0]!._id) });
    await call(g, 'queue:add', { code, songId: String(songs[1]!._id) });
    expect((await call(g, 'queue:remove', { code, index: 0 })).error?.code).toBe('FORBIDDEN'); // host's item
    expect((await call(g, 'queue:remove', { code, index: 1 })).ok).toBe(true); // own item
    expect((await call(h, 'queue:remove', { code, index: 5 })).error?.code).toBe('NOT_FOUND');
    expect((await call(o, 'queue:add', { code, songId: String(songs[2]!._id) })).error?.code).toBe('FORBIDDEN');
  });

  it('enforces capacity', async () => {
    const { host, code } = await world();
    await ListeningRoom.updateOne({ code }, { maxParticipants: 2 });
    const a = await makeUser(); const b = await makeUser();
    const h = await open(host); const sa = await open(a); const sb = await open(b);
    await call(h, 'room:join', { code }); await call(sa, 'room:join', { code });
    expect((await call(sb, 'room:join', { code })).error?.code).toBe('ROOM_FULL');
  });
});

describe('presence, reconnect and host handoff', () => {
  it('marks participants offline on disconnect and resyncs them on reconnect', async () => {
    const { host, guest, songs, code } = await world();
    const h = await open(host); let g = await open(guest);
    await call(h, 'room:join', { code }); await call(g, 'room:join', { code });
    const offline = next(h, 'room:participants');
    g.disconnect();
    expect((await offline).find((p: { displayName: string }) => p.displayName === guest.user.displayName).online).toBe(false);

    await call(h, 'queue:add', { code, songId: String(songs[0]!._id) }); // state changes while guest is away
    await ctl(h, code, { action: 'play' });

    g = await open(guest);
    const snap = (await call(g, 'room:join', { code })).data;
    expect(snap.playback.isPlaying).toBe(true); // resynced to authoritative state
    expect(snap.participants.find((p: { displayName: string }) => p.displayName === guest.user.displayName).online).toBe(true);
  });

  it('stays online while another device of the same user is still connected', async () => {
    const { host, guest, code } = await world();
    const h = await open(host); const g1 = await open(guest); const g2 = await open(guest);
    await call(h, 'room:join', { code }); await call(g1, 'room:join', { code }); await call(g2, 'room:join', { code });
    g1.disconnect();
    await sleep(300);
    const p = await RoomParticipant.findOne({ userId: guest.user._id });
    expect(p?.online).toBe(true);
    g2.disconnect();
    await sleep(300);
    expect((await RoomParticipant.findOne({ userId: guest.user._id }))?.online).toBe(false);
  });

  it('hands the room to the longest-present participant when the host leaves, and closes when empty', async () => {
    const { host, guest, code } = await world();
    const h = await open(host); const g = await open(guest);
    await call(h, 'room:join', { code }); await call(g, 'room:join', { code });
    const left = await call(h, 'room:leave', { code });
    expect(left.data).toMatchObject({ closed: false, newHostId: String(guest.user._id) });
    expect((await ListeningRoom.findOne({ code }))?.hostId.toString()).toBe(String(guest.user._id));
    expect((await ctl(g, code, { action: 'play' })).error?.message).toMatch(/queue/i); // guest now passes the host check
    expect((await call(g, 'room:leave', { code })).data.closed).toBe(true); // last one out: ack reports closed
    expect((await call(h, 'room:join', { code })).error?.code).toBe('ROOM_CLOSED');
  });

  it('REST close broadcasts room:closed to connected members', async () => {
    const { host, guest, code } = await world();
    const g = await open(guest); const h = await open(host);
    await call(h, 'room:join', { code }); await call(g, 'room:join', { code });
    const closed = next(g, 'room:closed');
    await request(app).delete(`/api/v1/rooms/${code}`).set(host.auth).expect(200);
    expect((await closed).code).toBe(code);
  });
});

describe('abuse protection & live events', () => {
  it('limits guessing of room codes per user (REST and socket share one budget); real codes and other users are unaffected', async () => {
    const { guest, host, code } = await world();
    const g = await open(guest);
    for (let i = 0; i < 5; i++) expect((await request(app).get(`/api/v1/rooms/ZZZZZ${'ABCDE'[i]}`).set(guest.auth)).status).toBe(404);
    for (let i = 0; i < 5; i++) expect((await call(g, 'room:join', { code: `YYYYY${'ABCDE'[i]}` })).error?.code).toBe('NOT_FOUND');
    // budget (10) is spent: even the correct code is refused for now, on both transports
    const blocked = await request(app).get(`/api/v1/rooms/${code}`).set(guest.auth);
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    expect((await call(g, 'room:join', { code })).error?.code).toBe('RATE_LIMITED');
    // someone else is not punished for it, and a host's own room keeps working
    expect((await request(app).get(`/api/v1/rooms/${code}`).set(host.auth)).status).toBe(200);
    // a successful lookup never counts against the budget
    const other = await makeUser();
    for (let i = 0; i < 15; i++) expect((await request(app).get(`/api/v1/rooms/${code}`).set(other.auth)).status).toBe(200);
  });

  it('rate-limits event floods per socket', async () => {
    const u = await makeUser();
    const s = await open(u);
    const results = await Promise.all(Array.from({ length: 120 }, () => call(s, 'room:join', { code: 'ZZZZZZ' })));
    expect(results.some((r) => r.error?.code === 'RATE_LIMITED')).toBe(true);
    expect(results.some((r) => r.error?.code === 'NOT_FOUND')).toBe(true);
  });

  it('pushes collaborative playlist edits to authorised watchers only', async () => {
    const cat = await makeCatalog(); const song = await makeSong(cat.artist._id);
    const owner = await makeUser(); const editor = await makeUser(); const stranger = await makeUser();
    const pl = (await request(app).post('/api/v1/playlists').set(owner.auth).send({ name: 'Live' })).body.data.id as string;
    await request(app).post(`/api/v1/playlists/${pl}/collaborators`).set(owner.auth).send({ userId: String(editor.user._id), permission: 'edit' });
    const e = await open(editor); const s = await open(stranger);
    expect((await call(e, 'playlist:watch', { playlistId: pl })).ok).toBe(true);
    expect((await call(s, 'playlist:watch', { playlistId: pl })).error?.code).toBe('NOT_FOUND');
    const update = next(e, 'playlist:updated');
    await request(app).post(`/api/v1/playlists/${pl}/songs`).set(owner.auth).send({ songIds: [String(song._id)] }).expect(200);
    expect(await update).toMatchObject({ playlistId: pl, action: 'add', by: String(owner.user._id), version: expect.any(Number) });
  });

  it('delivers new notifications to the user\'s sockets in real time', async () => {
    const a = await makeUser(); const b = await makeUser();
    const sb = await open(b);
    const pushed = next(sb, 'notification:new');
    await request(app).post(`/api/v1/users/${b.user._id}/follow`).set(a.auth).expect(200);
    expect(await pushed).toMatchObject({ type: 'follower', title: 'New follower' });
  });
});

describe('position maths', () => {
  it('advances only while playing', () => {
    const t0 = new Date(1_000_000);
    expect(currentPositionMs({ isPlaying: true, positionMs: 5000, updatedAtServer: t0 }, 1_003_000)).toBe(8000);
    expect(currentPositionMs({ isPlaying: false, positionMs: 5000, updatedAtServer: t0 }, 1_003_000)).toBe(5000);
    expect(currentPositionMs({ isPlaying: true, positionMs: 5000, updatedAtServer: t0 }, 999_000)).toBe(5000); // never goes backwards on clock skew
  });
  it('unused import guard', () => { expect(Notification).toBeTruthy(); });
});
