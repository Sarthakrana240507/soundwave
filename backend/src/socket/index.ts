import type { Server as HttpServer } from 'node:http';
import { createAdapter } from '@socket.io/redis-adapter';
import { Server, type Socket } from 'socket.io';
import type { ZodType } from 'zod';
import { corsOrigins } from '../config/env.js';
import { getRedis } from '../config/redis.js';
import { verifyAccessToken } from '../middlewares/auth.js';
import { User } from '../models/index.js';
import { playlistService } from '../services/playlist.service.js';
import { roomService } from '../services/room.service.js';
import { AppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import * as v from '../validators/room.validators.js';
import { setIo } from './emitter.js';

type Ack = (res: { ok: true; data?: unknown } | { ok: false; error: { code: string; message: string } }) => void;
const roomChan = (code: string) => `room:${code}`;

function errorOf(err: unknown) {
  if (err instanceof AppError) return { code: err.code, message: err.message };
  if (err && typeof err === 'object' && 'issues' in err) return { code: 'VALIDATION_ERROR', message: 'Invalid event payload' };
  logger.error({ err }, 'Socket handler error');
  return { code: 'INTERNAL_ERROR', message: 'Something went wrong' };
}

/** Per-socket token bucket: stops a single client flooding control events. */
function rateLimiter(capacity = 30, refillPerSec = 10) {
  let tokens = capacity;
  let last = Date.now();
  return () => {
    const now = Date.now();
    tokens = Math.min(capacity, tokens + ((now - last) / 1000) * refillPerSec);
    last = now;
    if (tokens < 1) return false;
    tokens -= 1;
    return true;
  };
}

export async function attachSocket(httpServer: HttpServer) {
  const io = new Server(httpServer, { cors: { origin: corsOrigins, credentials: true }, maxHttpBufferSize: 10_000, pingInterval: 10_000, pingTimeout: 8_000 });

  // Horizontal scaling: with Redis, rooms/broadcasts span instances. Without it, a single instance is assumed.
  const redis = getRedis();
  if (redis) {
    // The shared client refuses to queue commands while disconnected (so ordinary requests fail fast). The adapter's own connections
    // must NOT: they subscribe the instant they are created, before the TCP connection exists, and without a queue that
    // subscription fails silently and rooms stop crossing instances. Queue for these two, and log (not crash) on errors.
    const adapterClient = () => {
      const c = redis.duplicate({ enableOfflineQueue: true, maxRetriesPerRequest: null });
      c.on('error', (err) => logger.warn({ err: err.message }, 'Socket.IO adapter Redis error'));
      return c;
    };
    io.adapter(createAdapter(adapterClient(), adapterClient()));
    logger.info('Socket.IO using Redis adapter');
  }

  // Authentication: identity from a verified access token + a live DB check (suspension takes effect on reconnect).
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token as string | undefined;
      if (!token) return next(new Error('UNAUTHORIZED'));
      const claims = verifyAccessToken(token);
      const user = await User.findById(claims.id).select('status displayName').lean();
      if (!user || user.status !== 'active') return next(new Error('UNAUTHORIZED'));
      socket.data.userId = claims.id;
      socket.data.rooms = new Set<string>();
      next();
    } catch {
      next(new Error('UNAUTHORIZED'));
    }
  });

  const broadcastState = async (code: string) => io.to(roomChan(code)).emit('room:state', await roomService.snapshot(code));

  io.on('connection', (socket: Socket) => {
    const userId = socket.data.userId as string;
    const rooms = socket.data.rooms as Set<string>;
    const allow = rateLimiter();
    void socket.join(`user:${userId}`);

    /** Wraps every handler: rate limit → validate → run → ack. Handlers can never crash the process. */
    const on = <T>(event: string, schema: ZodType<T>, fn: (p: T) => Promise<unknown>) =>
      socket.on(event, async (raw: unknown, ack?: Ack) => {
        const reply: Ack = typeof ack === 'function' ? ack : () => undefined;
        try {
          if (!allow()) return reply({ ok: false, error: { code: 'RATE_LIMITED', message: 'Slow down' } });
          reply({ ok: true, data: await fn(schema.parse(raw)) });
        } catch (err) {
          reply({ ok: false, error: errorOf(err) });
        }
      });

    socket.on('time:sync', (_p: unknown, ack?: Ack) => typeof ack === 'function' && ack({ ok: true, data: { serverTime: Date.now() } }));

    on('room:join', v.joinPayload, async ({ code }) => {
      const snap = await roomService.join(userId, code);
      await socket.join(roomChan(code));
      rooms.add(code);
      socket.to(roomChan(code)).emit('room:participants', snap.participants);
      return snap; // also serves as the resync response after a reconnect
    });

    on('room:leave', v.joinPayload, async ({ code }) => {
      const res = await roomService.leave(userId, code);
      await socket.leave(roomChan(code));
      rooms.delete(code);
      if (res.closed) io.to(roomChan(code)).emit('room:closed', { code });
      else await broadcastState(code);
      return res;
    });

    on('playback:control', v.controlPayload, async (cmd) => {
      const snap = await roomService.control(userId, cmd.code, cmd);
      io.to(roomChan(cmd.code)).emit('room:state', snap);
      return { revision: snap.playback.revision };
    });

    on('queue:add', v.queueAddPayload, async ({ code, songId }) => {
      const snap = await roomService.queueAdd(userId, code, songId);
      io.to(roomChan(code)).emit('room:state', snap);
      return { queueLength: snap.queue.length };
    });

    on('queue:remove', v.queueRemovePayload, async ({ code, index }) => {
      const snap = await roomService.queueRemove(userId, code, index);
      io.to(roomChan(code)).emit('room:state', snap);
      return { queueLength: snap.queue.length };
    });

    // Collaborative playlist editing: authorised watchers receive playlist:updated pushes from the service layer.
    on('playlist:watch', v.playlistWatchPayload, async ({ playlistId }) => {
      await playlistService.load(playlistId, userId, 'read');
      await socket.join(`playlist:${playlistId}`);
      return { watching: true };
    });
    on('playlist:unwatch', v.playlistWatchPayload, async ({ playlistId }) => {
      await socket.leave(`playlist:${playlistId}`);
      return { watching: false };
    });

    socket.on('disconnect', async () => {
      for (const code of rooms) {
        try {
          // another tab/device of the same user may still be in the room: only go offline when the last socket leaves
          const remaining = (await io.in(roomChan(code)).fetchSockets()).filter((s) => s.data.userId === userId && s.id !== socket.id);
          if (remaining.length) continue;
          await roomService.markOffline(userId, code);
          io.to(roomChan(code)).emit('room:participants', (await roomService.snapshot(code)).participants);
        } catch (err) {
          logger.warn({ err, code }, 'Presence update failed on disconnect');
        }
      }
    });
  });

  setIo(io);
  return io;
}
