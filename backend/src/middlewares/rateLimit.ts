import type { Redis } from 'ioredis';
import rateLimit, { MemoryStore, type ClientRateLimitInfo, type Options, type Store } from 'express-rate-limit';
import { RedisStore } from 'rate-limit-redis';
import { getRedis } from '../config/redis.js';

/**
 * A store that shares counters through Redis once Redis is actually connected, and counts in this process until then.
 *
 * Why not just `new RedisStore(...)`: that constructor immediately sends commands to load its Lua scripts. At start-up the Redis
 * client has not connected yet (and refuses to queue commands by design), so the load fails, nobody awaits that promise, and the
 * whole process crashes. Even if it survived, the failed promise would be reused for every later request, silently disabling shared
 * limits for the life of the process. So the real store is created lazily, only when the client reports `ready`, and is thrown away
 * (to be re-created on a later request) if its first script load fails.
 *
 * While Redis is unreachable (at start-up or mid-run) the in-memory counters keep the limits in force per instance, so an outage
 * weakens protection to "per instance" but never removes it and never fails a request.
 */
class ResilientStore implements Store {
  localKeys = false;
  private options!: Options;
  private readonly memory = new MemoryStore();
  private shared?: RedisStore;

  constructor(private readonly redis: Redis, private readonly name: string) {}

  init(options: Options): void {
    this.options = options;
    this.memory.init(options);
  }

  private current(): Store {
    if (!this.shared && this.redis.status === 'ready') {
      const store = new RedisStore({ prefix: `sw:rl:${this.name}:`, sendCommand: (...args: string[]) => this.redis.call(args[0]!, ...args.slice(1)) as Promise<never> });
      store.init(this.options);
      // Observe the script loads so a failure is handled here instead of crashing the process, and retry with a fresh store later.
      const loads = store as unknown as { incrementScriptSha: Promise<string>; getScriptSha: Promise<string> };
      Promise.all([loads.incrementScriptSha, loads.getScriptSha]).catch(() => {
        if (this.shared === store) this.shared = undefined;
      });
      this.shared = store;
    }
    return this.shared ?? this.memory;
  }

  /** Use the shared store; if Redis fails mid-request, count this hit in memory instead so protection degrades rather than disappears. */
  private async run<T>(fn: (s: Store) => T | Promise<T>): Promise<T> {
    const s = this.current();
    if (s === this.memory) return fn(s);
    try {
      return await fn(s);
    } catch {
      return fn(this.memory);
    }
  }

  increment(key: string): Promise<ClientRateLimitInfo> {
    return this.run((s) => s.increment(key));
  }
  decrement(key: string): Promise<void> {
    return this.run((s) => s.decrement(key));
  }
  resetKey(key: string): Promise<void> {
    return this.run((s) => s.resetKey(key));
  }
}

interface LimiterOptions {
  /** Distinguishes counters (e.g. "global", "auth"); part of the Redis key. */
  name: string;
  windowMs: number;
  limit: number;
  message: string;
  code?: string;
}

/** Per-IP limiter. Counters are shared by every API instance when Redis is configured and connected; otherwise per process. */
export function makeLimiter({ name, windowMs, limit, message, code = 'RATE_LIMITED' }: LimiterOptions) {
  const redis = getRedis();
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    passOnStoreError: true,
    message: { success: false, error: { code, message } },
    ...(redis ? { store: new ResilientStore(redis, name) } : {}),
  });
}
