import type { CookieOptions, Request, Response } from 'express';
import type { z } from 'zod';
import { env, isProd } from '../config/env.js';
import { authService } from '../services/auth.service.js';
import { tokenService } from '../services/token.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { forbidden, unauthorized } from '../utils/errors.js';
import { created, ok } from '../utils/response.js';
import type * as v from '../validators/auth.validators.js';

export const REFRESH_COOKIE = 'sw_refresh';
export const CSRF_HEADER = 'x-requested-with';
export const CSRF_VALUE = 'soundwave';

const cookieBase = (): CookieOptions => ({
  httpOnly: true,
  secure: isProd || env.NODE_ENV === 'staging',
  sameSite: 'strict',
  path: '/api/v1/auth',
  domain: env.COOKIE_DOMAIN || undefined,
});

type AuthResult = Awaited<ReturnType<typeof authService.refresh>>;

/** Web: refresh token only ever travels as an HttpOnly cookie. Mobile: returned in the body for secure storage. */
function respondWithSession(res: Response, result: AuthResult, client: 'web' | 'mobile', status = 200) {
  const { refreshToken, rememberMe, ...rest } = result;
  if (client === 'web') {
    res.cookie(REFRESH_COOKIE, refreshToken, {
      ...cookieBase(),
      ...(rememberMe ? { maxAge: tokenService.ttlMs(true) } : {}), // no maxAge => session cookie
    });
    return ok(res, rest, undefined, status);
  }
  return ok(res, { ...rest, refreshToken }, undefined, status);
}

const meta = (req: Request, rememberMe: boolean, deviceId?: string) => ({
  rememberMe,
  deviceId,
  userAgent: req.header('user-agent'),
  ip: req.ip,
});

export const authController = {
  register: asyncHandler(async (req, res) => {
    const body = req.validated.body as z.infer<typeof v.registerBody>;
    created(res, await authService.register(body));
  }),

  login: asyncHandler(async (req, res) => {
    const b = req.validated.body as z.infer<typeof v.idTokenBody>;
    const result = await authService.signIn(b.idToken, meta(req, b.rememberMe, b.deviceId), b);
    respondWithSession(res, result, b.client);
  }),

  refresh: asyncHandler(async (req, res) => {
    const body = req.validated.body as z.infer<typeof v.refreshBody>;
    const cookieToken = req.cookies?.[REFRESH_COOKIE] as string | undefined;
    const raw = body.refreshToken ?? cookieToken;
    if (!raw) throw unauthorized('Refresh token missing');
    // Cookie-borne requests must carry a custom header, which cross-site forms cannot set (CSRF defence in depth).
    if (!body.refreshToken && req.header(CSRF_HEADER) !== CSRF_VALUE) throw forbidden('Missing CSRF header');
    try {
      respondWithSession(res, await authService.refresh(raw), body.refreshToken ? 'mobile' : 'web');
    } catch (e) {
      res.clearCookie(REFRESH_COOKIE, cookieBase());
      throw e;
    }
  }),

  logout: asyncHandler(async (req, res) => {
    const body = req.validated.body as z.infer<typeof v.refreshBody>;
    const raw = body.refreshToken ?? (req.cookies?.[REFRESH_COOKIE] as string | undefined);
    await authService.logout({ rawRefreshToken: raw, userId: req.user?.id, sessionId: req.user?.sessionId });
    res.clearCookie(REFRESH_COOKIE, cookieBase());
    ok(res, { loggedOut: true });
  }),

  verifyEmail: asyncHandler(async (req, res) => {
    const { idToken } = req.validated.body as z.infer<typeof v.verifyEmailBody>;
    ok(res, await authService.verifyEmail(idToken));
  }),

  resendVerification: asyncHandler(async (req, res) => {
    const { email } = req.validated.body as z.infer<typeof v.resendBody>;
    await authService.resendVerification(email);
    ok(res, { message: 'If the account exists and is unverified, an email has been sent.' }, undefined, 202);
  }),

  forgotPassword: asyncHandler(async (req, res) => {
    const { email } = req.validated.body as z.infer<typeof v.resendBody>;
    await authService.forgotPassword(email);
    ok(res, { message: 'If the account exists, a reset email has been sent.' }, undefined, 202);
  }),

  resetPassword: asyncHandler(async (req, res) => {
    const b = req.validated.body as z.infer<typeof v.resetPasswordBody>;
    await authService.resetPassword(b.oobCode, b.newPassword);
    ok(res, { message: 'Password updated. Please sign in.' });
  }),

  listSessions: asyncHandler(async (req, res) => {
    ok(res, await authService.listSessions(req.user!.id, req.user!.sessionId));
  }),

  revokeSession: asyncHandler(async (req, res) => {
    const { id } = req.validated.params as z.infer<typeof v.sessionParams>;
    await authService.revokeSession(req.user!.id, id);
    ok(res, { revoked: true });
  }),
};
