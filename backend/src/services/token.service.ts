import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { env } from '../config/env.js';
import { RefreshToken } from '../models/index.js';
import { sessionRepository } from '../repositories/session.repository.js';
import { unauthorized } from '../utils/errors.js';

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
const newToken = () => randomBytes(48).toString('base64url');

/** "Remember me" sessions live REFRESH_TOKEN_TTL_DAYS; others 24h. */
const ttlMs = (rememberMe: boolean) => (rememberMe ? env.REFRESH_TOKEN_TTL_DAYS * 86_400_000 : 86_400_000);

export interface SessionMeta {
  deviceId?: string;
  userAgent?: string;
  ip?: string;
  rememberMe: boolean;
}

export const tokenService = {
  async createSession(userId: string, meta: SessionMeta) {
    const raw = newToken();
    const session = await RefreshToken.create({
      userId,
      familyId: randomUUID(),
      tokenHash: sha256(raw),
      deviceId: meta.deviceId,
      userAgent: meta.userAgent?.slice(0, 300),
      ip: meta.ip,
      rememberMe: meta.rememberMe,
      expiresAt: new Date(Date.now() + ttlMs(meta.rememberMe)),
    });
    return { session, refreshToken: raw };
  },

  /**
   * Rotates atomically: the old hash is swapped for a new one in a single findOneAndUpdate, so two
   * concurrent requests cannot both succeed. Presenting an already-rotated token means it was
   * copied/stolen, so the whole session family is revoked.
   */
  async rotate(raw: string) {
    const oldHash = sha256(raw);
    const next = newToken();
    const session = await RefreshToken.findOneAndUpdate(
      { tokenHash: oldHash, revokedAt: null, expiresAt: { $gt: new Date() } },
      {
        $set: { tokenHash: sha256(next), lastUsedAt: new Date() },
        $push: { previousHashes: { $each: [oldHash], $slice: -10 } },
      },
      { returnDocument: 'after' },
    );
    if (session) return { session, refreshToken: next };

    const reused = await RefreshToken.findOne({ previousHashes: oldHash });
    if (reused) await sessionRepository.revokeFamily(reused.familyId);
    throw unauthorized(reused ? 'Session revoked: refresh token reuse detected' : 'Invalid or expired refresh token');
  },

  async revokeByRaw(raw: string) {
    await RefreshToken.updateOne({ tokenHash: sha256(raw), revokedAt: null }, { $set: { revokedAt: new Date() } });
  },

  ttlMs,
};
