import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from '../config/env.js';
import { forbidden, unauthorized } from '../utils/errors.js';

const mac = (songId: string, userId: string, exp: number) =>
  createHmac('sha256', env.STREAM_URL_SECRET).update(`${songId}.${userId}.${exp}`).digest('base64url');

/** URL bound to one song + one user + an expiry. Short-lived so it can't be shared usefully. */
export function signStreamUrl(songId: string, userId: string) {
  const exp = Math.floor(Date.now() / 1000) + env.STREAM_URL_TTL_SECONDS;
  const sig = mac(songId, userId, exp);
  const q = new URLSearchParams({ uid: userId, exp: String(exp), sig });
  return {
    url: `${env.API_BASE_URL}/api/v1/songs/${songId}/stream?${q}`,
    expiresAt: new Date(exp * 1000).toISOString(),
  };
}

export function verifyStreamSignature(songId: string, q: { uid?: string; exp?: string; sig?: string }): string {
  const exp = Number(q.exp);
  if (!q.uid || !q.sig || !Number.isInteger(exp)) throw unauthorized('Invalid stream signature');
  if (exp < Math.floor(Date.now() / 1000)) throw unauthorized('Stream URL expired');
  const expected = Buffer.from(mac(songId, q.uid, exp));
  const given = Buffer.from(q.sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) throw unauthorized('Invalid stream signature');
  return q.uid;
}

/** Entitlement rules live here, independent of any client. Plans come from the DB, never the request. */
export function assertCanStream(plan: string, song: { premiumOnly: boolean }) {
  if (song.premiumOnly && plan === 'free') throw forbidden('This track requires a Premium plan');
}

/** Parses a single-range header. Returns null for "no range", 'invalid' if unsatisfiable. */
export function parseRange(header: string | undefined, size: number): { start: number; end: number } | 'invalid' | null {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === '' && m[2] === '')) return 'invalid';
  let start: number;
  let end: number;
  if (m[1] === '') {
    const suffix = Number(m[2]);
    if (suffix === 0) return 'invalid';
    start = Math.max(size - suffix, 0);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (start >= size || start > end) return 'invalid';
  return { start, end };
}
