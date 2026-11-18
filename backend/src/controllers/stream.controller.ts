import type { RequestHandler } from 'express';
import type { z } from 'zod';
import { Song, User } from '../models/index.js';
import { verifyAccessToken } from '../middlewares/auth.js';
import { assertCanStream, parseRange, signStreamUrl, verifyStreamSignature } from '../services/stream.service.js';
import { recordSkip } from '../services/skip.service.js';
import { storage } from '../services/storage.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError, notFound, unauthorized } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { ok } from '../utils/response.js';
import type { idParams } from '../validators/catalog.validators.js';

/**
 * Listeners can stream approved songs. Moderators (admins) and a song's own artist may also stream it while it is still
 * pending review, so reviewers can hear what they approve. Role and ownership come from the database, not the token.
 * Removed songs have no file and are never streamable.
 */
async function loadStreamable(songId: string, userId: string) {
  const [song, user] = await Promise.all([
    Song.findOne({ _id: songId, status: { $ne: 'removed' } }).select('+audio.key +audio.sizeBytes premiumOnly audio.mimeType status artistId'),
    User.findById(userId).select('plan status role artistId').lean(),
  ]);
  if (!user || user.status !== 'active') throw unauthorized('Account is not available');
  if (!song) throw notFound('Song');
  if (song.status !== 'approved') {
    const staff = user.role === 'admin' || (user.role === 'artist' && !!user.artistId && String(user.artistId) === String(song.artistId));
    if (!staff) throw notFound('Song'); // don't reveal that an unreleased song exists
    return song; // staff previews bypass plan gating: it's their own/moderated content
  }
  assertCanStream(user.plan, song);
  return song;
}

/** Mint a short-lived signed URL (for <audio> tags, downloads, other players that can't set headers). */
export const streamUrl: RequestHandler = asyncHandler(async (req, res) => {
  const { id } = req.validated.params as z.infer<typeof idParams>;
  await loadStreamable(id, req.user!.id);
  const { reason } = (req.validated.query ?? {}) as { reason?: 'skip' };
  let skips: { limit: number | null; remaining: number | null } | undefined;
  if (reason === 'skip') {
    const u = await User.findById(req.user!.id).select('plan').lean();
    skips = await recordSkip(req.user!.id, u!.plan);
  }
  ok(res, { ...signStreamUrl(id, req.user!.id), ...(skips ? { skipsRemaining: skips.remaining, skipsPerHour: skips.limit } : {}) });
});

/** Accepts EITHER a Bearer access token OR a valid signed URL. Never an unauthenticated request. */
export const streamAuth: RequestHandler = Object.assign((req: Parameters<RequestHandler>[0], _res: Parameters<RequestHandler>[1], next: Parameters<RequestHandler>[2]) => {
  try {
    const q = req.query as { uid?: string; exp?: string; sig?: string };
    if (q.sig) {
      req.streamUserId = verifyStreamSignature(req.params.id as string, q);
    } else {
      const h = req.header('authorization');
      if (!h?.startsWith('Bearer ')) throw unauthorized();
      req.streamUserId = verifyAccessToken(h.slice(7)).id;
    }
    next();
  } catch (e) {
    next(e);
  }
}, { __auth: 'bearer-or-signed' as const });

export const stream: RequestHandler = asyncHandler(async (req, res) => {
  const { id } = req.validated.params as z.infer<typeof idParams>;
  const song = await loadStreamable(id, req.streamUserId!);
  const key = song.audio?.key;
  const size = key ? await storage.size(key) : null;
  if (!key || size === null) throw new AppError(404, 'MEDIA_MISSING', 'Audio file is unavailable');

  const range = parseRange(req.header('range'), size);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', song.audio!.mimeType);
  res.setHeader('Cache-Control', 'private, no-store'); // authorised content must not sit in shared caches
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // Helmet defaults to same-origin, which would stop a web player on another origin from loading this in <audio>.
  // Access is already gated by the signed URL / bearer token, so cross-origin embedding is intended here.
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');

  if (range === 'invalid') {
    res.setHeader('Content-Range', `bytes */${size}`);
    throw new AppError(416, 'RANGE_NOT_SATISFIABLE', 'Requested range not satisfiable');
  }
  const { start, end } = range ?? { start: 0, end: size - 1 };
  if (range) {
    res.status(206).setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
  }
  res.setHeader('Content-Length', end - start + 1);

  const file = storage.read(key, { start, end }); // streamed from disk in chunks; never fully buffered
  file.on('error', (err) => {
    logger.error({ err, songId: id }, 'Stream read error');
    res.destroy(err);
  });
  res.on('close', () => file.destroy());
  file.pipe(res);
});
