import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { closeRedis, getRedis } from '../../src/config/redis.js';
import { env } from '../../src/config/env.js';

/**
 * Regression for a start-up crash found by the full-stack CI job: the API was configured with Redis but started before Redis was
 * connected. The Redis rate-limit store tried to load its scripts immediately, the command was refused, and the unhandled rejection
 * killed the process. The API must start, keep limiting in memory, and switch to Redis once it is reachable.
 */
let hasRedis = true;
try { execFileSync('redis-server', ['--version'], { stdio: 'ignore' }); } catch { hasRedis = false; }

const PORT = 6394;
let proc: ChildProcess | null = null;
const mutableEnv = env as unknown as Record<string, string | undefined>;
const unhandled: unknown[] = [];
const onUnhandled = (e: unknown) => unhandled.push(e);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const redisCli = (...a: string[]) => execFileSync('redis-cli', ['-p', String(PORT), ...a], { encoding: 'utf8' }).trim();

describe.skipIf(!hasRedis)('rate limiting when the API starts before Redis is up', () => {
  afterAll(async () => {
    process.off('unhandledRejection', onUnhandled);
    await closeRedis();
    mutableEnv.REDIS_URL = undefined;
    proc?.kill('SIGKILL');
  });

  it('starts without crashing, limits in memory meanwhile, then shares counters through Redis once it is reachable', async () => {
    process.on('unhandledRejection', onUnhandled);
    mutableEnv.REDIS_URL = `redis://127.0.0.1:${PORT}`; // nothing is listening yet
    const app = createApp({ rateLimitPerMinute: 4 });
    const hit = () => request(app).get('/api/v1/health/live').set('X-Forwarded-For', '203.0.113.99');

    // Redis is down: still served, and still limited (per process).
    const early = [];
    for (let i = 0; i < 5; i++) early.push((await hit()).status);
    expect(early).toEqual([200, 200, 200, 200, 429]);

    // Redis comes up; the client connects in the background.
    proc = spawn('redis-server', ['--port', String(PORT), '--save', '', '--appendonly', 'no'], { stdio: 'ignore' });
    const client = getRedis()!;
    for (let i = 0; i < 100 && client.status !== 'ready'; i++) await sleep(100);
    expect(client.status).toBe('ready');

    // From the next request on, counting happens in Redis.
    expect((await hit()).status).toBe(200);
    expect(redisCli('keys', 'sw:rl:global:*')).toContain('203.0.113.99');

    expect(unhandled).toEqual([]); // nothing escaped as an unhandled rejection (which would have killed the process)
  });
});
