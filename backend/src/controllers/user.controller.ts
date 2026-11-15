import type { z } from 'zod';
import { REFRESH_COOKIE } from './auth.controller.js';
import { authService } from '../services/auth.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/response.js';
import type { updateProfileBody } from '../validators/auth.validators.js';

export const userController = {
  me: asyncHandler(async (req, res) => ok(res, await authService.getProfile(req.user!.id))),

  updateMe: asyncHandler(async (req, res) => {
    const patch = req.validated.body as z.infer<typeof updateProfileBody>;
    ok(res, await authService.updateProfile(req.user!.id, patch));
  }),

  deleteMe: asyncHandler(async (req, res) => {
    await authService.deleteAccount(req.user!.id);
    res.clearCookie(REFRESH_COOKIE, { path: '/api/v1/auth' });
    ok(res, { deleted: true });
  }),
};
