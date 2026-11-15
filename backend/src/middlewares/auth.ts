import type { RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { forbidden, unauthorized } from '../utils/errors.js';

export type Role = 'user' | 'artist' | 'admin';
export interface AuthUser {
  id: string;
  role: Role;
  sessionId: string;
}

export function signAccessToken(u: AuthUser): string {
  return jwt.sign({ role: u.role, sid: u.sessionId }, env.JWT_ACCESS_SECRET, {
    subject: u.id,
    expiresIn: env.ACCESS_TOKEN_TTL as jwt.SignOptions['expiresIn'],
    issuer: 'soundwave',
    algorithm: 'HS256',
  });
}

export function verifyAccessToken(token: string): AuthUser {
  try {
    const p = jwt.verify(token, env.JWT_ACCESS_SECRET, { issuer: 'soundwave', algorithms: ['HS256'] });
    if (typeof p === 'string' || !p.sub || !p['role'] || !p['sid']) throw new Error('bad claims');
    return { id: p.sub, role: p['role'] as Role, sessionId: String(p['sid']) };
  } catch {
    throw unauthorized('Invalid or expired access token');
  }
}

/** Role comes from the signed token only — never from request input. */
export const authenticate: RequestHandler = Object.assign((req: Parameters<RequestHandler>[0], _res: Parameters<RequestHandler>[1], next: Parameters<RequestHandler>[2]) => {
  const h = req.header('authorization');
  if (!h?.startsWith('Bearer ')) return next(unauthorized());
  try {
    req.user = verifyAccessToken(h.slice(7));
    next();
  } catch (e) {
    next(e);
  }
}, { __auth: 'bearer' as const });

export const requireRole = (...roles: Role[]): RequestHandler =>
  Object.assign(
    ((req, _res, next) => {
      if (!req.user) return next(unauthorized());
      if (!roles.includes(req.user.role)) return next(forbidden());
      next();
    }) as RequestHandler,
    { __roles: roles },
  );
