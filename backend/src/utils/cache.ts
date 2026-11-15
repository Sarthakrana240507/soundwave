import { getRedis } from '../config/redis.js';
import { logger } from './logger.js';

/** Read-through cache: Redis when configured, otherwise a small in-process TTL map. Failures degrade to a cache miss. */
const local = new Map<string, { v: string; exp: number }>();
const LOCAL_MAX = 500;

export async function cached<T>(key: string, ttlSec: number, load: () => Promise<T>): Promise<T> {
  const redis = getRedis();
  try {
    const hit = redis ? await redis.get(`sw:${key}`) : (local.get(key) && local.get(key)!.exp > Date.now() ? local.get(key)!.v : null);
    if (hit) return JSON.parse(hit) as T;
  } catch (err) {
    logger.warn({ err, key }, 'cache read failed');
  }
  const value = await load();
  const json = JSON.stringify(value);
  try {
    if (redis) await redis.set(`sw:${key}`, json, 'EX', ttlSec);
    else {
      if (local.size >= LOCAL_MAX) local.delete(local.keys().next().value!);
      local.set(key, { v: json, exp: Date.now() + ttlSec * 1000 });
    }
  } catch (err) {
    logger.warn({ err, key }, 'cache write failed');
  }
  return value;
}

export async function invalidate(...keys: string[]) {
  const redis = getRedis();
  for (const k of keys) {
    local.delete(k);
    try {
      if (redis) await redis.del(`sw:${k}`);
    } catch (err) {
      logger.warn({ err, key: k }, 'cache invalidate failed');
    }
  }
}
