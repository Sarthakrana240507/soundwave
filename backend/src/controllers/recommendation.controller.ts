import type { z } from 'zod';
import { recommendationService as r } from '../services/recommendation.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { notFound } from '../utils/errors.js';
import { ok } from '../utils/response.js';
import type * as v from '../validators/recommendation.validators.js';

export const recommendationController = {
  list: asyncHandler(async (req, res) => {
    const q = req.validated.query as z.infer<typeof v.recQuery>;
    ok(res, await r.recommend(req.user!.id, q));
  }),
  dailyMix: asyncHandler(async (req, res) => ok(res, await r.dailyMix(req.user!.id, (req.validated.query as z.infer<typeof v.recQuery>).tzOffsetMin))),
  feedback: asyncHandler(async (req, res) => {
    const b = req.validated.body as z.infer<typeof v.feedbackBody>;
    const out = await r.feedback(req.user!.id, b.songId, b.action);
    if (!out) throw notFound('Song');
    ok(res, out);
  }),
};
