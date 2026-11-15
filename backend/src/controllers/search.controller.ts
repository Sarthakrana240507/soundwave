import type { Request } from 'express';
import type { z } from 'zod';
import { searchService } from '../services/search.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/response.js';
import type * as v from '../validators/search.validators.js';

export const searchController = {
  search: asyncHandler(async (req: Request, res) => {
    const { data, meta } = await searchService.search(req.user!.id, req.validated.query as z.infer<typeof v.searchQuery>);
    ok(res, data, meta);
  }),
  suggestions: asyncHandler(async (req, res) => ok(res, await searchService.suggestions(req.user!.id, (req.validated.query as z.infer<typeof v.suggestQuery>).q))),
  trending: asyncHandler(async (_req, res) => ok(res, await searchService.trending())),
  recent: asyncHandler(async (req, res) => ok(res, await searchService.recent(req.user!.id))),
  clearRecent: asyncHandler(async (req, res) => ok(res, await searchService.clearRecent(req.user!.id))),
};
