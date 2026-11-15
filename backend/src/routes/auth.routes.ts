import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';
import { authController as c } from '../controllers/auth.controller.js';
import { authenticate } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import * as v from '../validators/auth.validators.js';

export const authRouter = Router();

// Brute-force / enumeration / email-bombing protection on unauthenticated endpoints.
const strict = rateLimit({
  windowMs: 15 * 60_000,
  limit: env.NODE_ENV === 'test' ? 10_000 : 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many attempts, try again later' } },
});

authRouter.post('/register', strict, validate({ body: v.registerBody }), c.register);
authRouter.post('/login', strict, validate({ body: v.idTokenBody }), c.login);
authRouter.post('/google', strict, validate({ body: v.idTokenBody }), c.login);
authRouter.post('/refresh', strict, validate({ body: v.refreshBody }), c.refresh);
authRouter.post('/logout', validate({ body: v.refreshBody }), c.logout);
authRouter.post('/verify-email', strict, validate({ body: v.verifyEmailBody }), c.verifyEmail);
authRouter.post('/resend-verification', strict, validate({ body: v.resendBody }), c.resendVerification);
authRouter.post('/forgot-password', strict, validate({ body: v.resendBody }), c.forgotPassword);
authRouter.post('/reset-password', strict, validate({ body: v.resetPasswordBody }), c.resetPassword);
authRouter.get('/sessions', authenticate, c.listSessions);
authRouter.delete('/sessions/:id', authenticate, validate({ params: v.sessionParams }), c.revokeSession);
