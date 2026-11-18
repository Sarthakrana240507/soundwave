import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { SkipLog } from '../../src/models/index.js';
import { makeCatalog, makeSong, makeUser } from '../helpers/catalog.js';
import { clearTestDb, startTestDb, stopTestDb } from '../helpers/db.js';

const app = createApp();
let songId: string;
beforeAll(startTestDb);
afterAll(stopTestDb);
beforeEach(async () => {
  await clearTestDb();
  const { artist } = await makeCatalog();
  songId = String((await makeSong(artist._id))._id);
});
const link = (auth: Record<string, string>, reason?: string) => request(app).get(`/api/v1/songs/${songId}/stream-url${reason ? `?reason=${reason}` : ''}`).set(auth);

describe('free-plan skip limit', () => {
  it('allows 6 skips an hour, tells the client how many are left, and refuses the 7th with when it resets', async () => {
    const u = await makeUser();
    for (let i = 1; i <= 6; i++) {
      const r = await link(u.auth, 'skip');
      expect(r.status).toBe(200);
      expect(r.body.data).toMatchObject({ skipsPerHour: 6, skipsRemaining: 6 - i });
    }
    const over = await link(u.auth, 'skip');
    expect(over.status).toBe(429);
    expect(over.body.error.code).toBe('SKIP_LIMIT_REACHED');
    expect(over.body.error.details.limit).toBe(6);
    expect(new Date(over.body.error.details.resetsAt).getTime()).toBeGreaterThan(Date.now());
    expect(await SkipLog.countDocuments({ userId: u.user._id })).toBe(6); // the refused attempt left no record
  });

  it('only counts skips: choosing a song to play is never limited', async () => {
    const u = await makeUser();
    for (let i = 0; i < 20; i++) expect((await link(u.auth)).status).toBe(200);
    expect(await SkipLog.countDocuments({})).toBe(0);
  });

  it('is rolling: skips older than an hour stop counting', async () => {
    const u = await makeUser();
    await SkipLog.insertMany(Array.from({ length: 6 }, () => ({ userId: u.user._id, at: new Date(Date.now() - 61 * 60_000) })));
    expect((await link(u.auth, 'skip')).status).toBe(200);
  });

  it('is per user', async () => {
    const a = await makeUser();
    const b = await makeUser();
    for (let i = 0; i < 6; i++) await link(a.auth, 'skip');
    expect((await link(a.auth, 'skip')).status).toBe(429);
    expect((await link(b.auth, 'skip')).status).toBe(200);
  });

  it('paid plans have unlimited skips and are not recorded', async () => {
    const p = await makeUser('user', { plan: 'premium' });
    for (let i = 0; i < 10; i++) {
      const r = await link(p.auth, 'skip');
      expect(r.status).toBe(200);
      expect(r.body.data).toMatchObject({ skipsRemaining: null, skipsPerHour: null }); // null = unlimited
    }
    expect(await SkipLog.countDocuments({ userId: p.user._id })).toBe(0);
  });

  it('simultaneous skips cannot slip past the limit', async () => {
    const u = await makeUser();
    const results = await Promise.all(Array.from({ length: 12 }, () => link(u.auth, 'skip')));
    expect(results.filter((r) => r.status === 200).length).toBeLessThanOrEqual(6);
    expect(await SkipLog.countDocuments({ userId: u.user._id })).toBeLessThanOrEqual(6);
  });

  it('rejects unknown reasons', async () => {
    const u = await makeUser();
    expect((await link(u.auth, 'banana')).status).toBe(400);
  });
});
