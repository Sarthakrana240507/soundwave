import rateLimit from 'express-rate-limit';
import { RedisStore } from 'rate-limit-redis';
import { getRedis } from '../config/redis.js';

interface Options {
  /** Distinguishes counters (e.g. "global", "auth"); part of the Redis key. */
  name: string;
  windowMs: number;
  limit: number;
  message: string;
  code?: string;
}

/**
 * Per-IP limiter. With Redis configured the counters are SHARED by every API instance, so N replicas enforce one budget instead of N.
 * Without Redis it falls back to per-process memory. If Redis is configured but unreachable the request is allowed through
 * (`passOnStoreError`): losing rate limiting briefly is better than taking the whole API down with the cache.
 */
export function makeLimiter({ name, windowMs, limit, message, code = 'RATE_LIMITED' }: Options) {
  const redis = getRedis();
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    passOnStoreError: true,
    message: { success: false, error: { code, message } },
    ...(redis ? { store: new RedisStore({ prefix: `sw:rl:${name}:`, sendCommand: (...args: string[]) => redis.call(args[0]!, ...args.slice(1)) as Promise<never> }) } : {}),
  });
}
