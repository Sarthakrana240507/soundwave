import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { closeRedis, getRedis } from '../../src/config/redis.js';
import { env } from '../../src/config/env.js';

/**
 * Runs against a REAL redis-server (started on a spare port for the test). Skipped, loudly, when the binary is not installed,
 * so CI machines without Redis still pass; install Redis to run it.
 */
let hasRedis = true;
try { execFileSync('redis-server', ['--version'], { stdio: 'ignore' }); } catch { hasRedis = false; }

const PORT = 6391;
let proc: ChildProcess | null = null;
const mutableEnv = env as unknown as Record<string, string | undefined>;
const ping = (app: ReturnType<typeof createApp>, ip: string) => request(app).get('/api/v1/health/live').set('X-Forwarded-For', ip);

async function startRedis() {
  proc = spawn('redis-server', ['--port', String(PORT), '--save', '', '--appendonly', 'no'], { stdio: 'ignore' });
  for (let i = 0; i < 50; i++) {
    try {
      execFileSync('redis-cli', ['-p', String(PORT), 'ping'], { stdio: 'pipe' });
      return;
    } catch { await new Promise((r) => setTimeout(r, 100)); }
  }
  throw new Error('redis-server did not start');
}
const stopRedis = () => { proc?.kill('SIGKILL'); proc = null; };

describe.skipIf(!hasRedis)('rate limiting backed by Redis', () => {
  beforeAll(async () => {
    await startRedis();
    mutableEnv.REDIS_URL = `redis://127.0.0.1:${PORT}`;
    // The client connects in the background and does not queue commands while disconnected (by design), so a request that races the
    // very first connection is let through uncounted (fail-open). Production connects long before traffic; the test waits for it.
    const client = getRedis()!;
    for (let i = 0; i < 50 && client.status !== 'ready'; i++) await new Promise((r) => setTimeout(r, 100));
    expect(await client.ping()).toBe('PONG');
  });
  afterAll(async () => {
    await closeRedis();
    mutableEnv.REDIS_URL = undefined;
    stopRedis();
  });

  it('two API replicas share ONE budget per client instead of one each', async () => {
    const a = createApp({ rateLimitPerMinute: 5 });
    const b = createApp({ rateLimitPerMinute: 5 });
    const codes: number[] = [];
    for (let i = 0; i < 8; i++) codes.push((await ping(i % 2 ? a : b, '203.0.113.7')).status); // alternate replicas
    expect(codes.filter((c) => c === 200)).toHaveLength(5);
    expect(codes.slice(5)).toEqual([429, 429, 429]);
  });

  it('counts each client separately and answers with the standard error body', async () => {
    const app = createApp({ rateLimitPerMinute: 2 });
    await ping(app, '198.51.100.1');
    await ping(app, '198.51.100.1');
    const blocked = await ping(app, '198.51.100.1');
    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({ success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests' } });
    expect(blocked.headers['ratelimit-policy'] ?? blocked.headers.ratelimit).toBeTruthy();
    expect((await ping(app, '198.51.100.2')).status).toBe(200); // a different client is unaffected
  });

  it('keeps counting across a restart of the API process (the count lives in Redis)', async () => {
    const before = createApp({ rateLimitPerMinute: 3 });
    for (let i = 0; i < 3; i++) await ping(before, '192.0.2.9');
    const after = createApp({ rateLimitPerMinute: 3 }); // a "new process"
    expect((await ping(after, '192.0.2.9')).status).toBe(429);
  });

  it('if Redis goes down mid-run the API keeps serving and keeps limiting, per instance (degrades, never opens up or fails)', async () => {
    const app = createApp({ rateLimitPerMinute: 2 });
    expect((await ping(app, '192.0.2.50')).status).toBe(200); // creates the shared store while Redis is up
    stopRedis();
    await new Promise((r) => setTimeout(r, 300));
    const codes = [];
    for (let i = 0; i < 4; i++) codes.push((await ping(app, '192.0.2.51')).status);
    expect(codes).toEqual([200, 200, 429, 429]); // requests are answered, and the limit still holds in memory
  });
});
