import { Router } from 'express';
import { mongoReady } from '../config/db.js';
import { redisHealthy } from '../config/redis.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const healthRouter = Router();

/** Liveness: process is up. */
healthRouter.get('/live', (_req, res) => res.json({ status: 'ok', uptime: process.uptime() }));

/** Readiness: dependencies reachable. Redis is optional (null = not configured). */
healthRouter.get(
  '/ready',
  asyncHandler(async (_req, res) => {
    const mongo = mongoReady();
    const redis = await redisHealthy();
    const ready = mongo && redis !== false;
    res.status(ready ? 200 : 503).json({ status: ready ? 'ready' : 'degraded', checks: { mongo, redis } });
  }),
);
