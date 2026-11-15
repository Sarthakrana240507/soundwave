import type { z } from 'zod';
import { User } from '../models/index.js';
import { catalogService } from '../services/catalog.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/response.js';
import type * as v from '../validators/catalog.validators.js';

type Q<T extends z.ZodType> = z.infer<T>;

export const catalogController = {
  listSongs: asyncHandler(async (req, res) => {
    const { items, meta } = await catalogService.listSongs(req.validated.query as Q<typeof v.songListQuery>);
    ok(res, items, meta);
  }),
  getSong: asyncHandler(async (req, res) => {
    const u = await User.findById(req.user!.id).select('artistId').lean();
    const { id } = req.validated.params as Q<typeof v.idParams>;
    ok(res, await catalogService.getSong(id, { role: req.user!.role, artistId: u?.artistId ? String(u.artistId) : undefined }));
  }),
  listAlbums: asyncHandler(async (req, res) => {
    const { items, meta } = await catalogService.listAlbums(req.validated.query as Q<typeof v.albumListQuery>);
    ok(res, items, meta);
  }),
  getAlbum: asyncHandler(async (req, res) => ok(res, await catalogService.getAlbum((req.validated.params as Q<typeof v.idParams>).id))),
  listArtists: asyncHandler(async (req, res) => {
    const { items, meta } = await catalogService.listArtists(req.validated.query as Q<typeof v.artistListQuery>);
    ok(res, items, meta);
  }),
  getArtist: asyncHandler(async (req, res) =>
    ok(res, await catalogService.getArtist((req.validated.params as Q<typeof v.idParams>).id, req.user!.id)),
  ),
  shareSong: asyncHandler(async (req, res) => ok(res, await catalogService.shareLink('song', (req.validated.params as Q<typeof v.idParams>).id))),
  shareAlbum: asyncHandler(async (req, res) => ok(res, await catalogService.shareLink('album', (req.validated.params as Q<typeof v.idParams>).id))),
  listGenres: asyncHandler(async (_req, res) => ok(res, await catalogService.listGenres())),
  followArtist: asyncHandler(async (req, res) =>
    ok(res, await catalogService.followArtist(req.user!.id, (req.validated.params as Q<typeof v.idParams>).id)),
  ),
  unfollowArtist: asyncHandler(async (req, res) =>
    ok(res, await catalogService.unfollowArtist(req.user!.id, (req.validated.params as Q<typeof v.idParams>).id)),
  ),
};
