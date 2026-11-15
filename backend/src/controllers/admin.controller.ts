import type { z } from 'zod';
import { audit } from '../services/audit.service.js';
import { catalogAdminService } from '../services/catalogAdmin.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { created } from '../utils/response.js';
import type * as v from '../validators/catalog.validators.js';

export const adminController = {
  createGenre: asyncHandler(async (req, res) => {
    const dto = await catalogAdminService.createGenre(req.validated.body as z.infer<typeof v.createGenreBody>);
    await audit(req, 'genre.create', { type: 'genre', id: dto.id });
    created(res, dto);
  }),
  createArtist: asyncHandler(async (req, res) => {
    const dto = await catalogAdminService.createArtist(req.validated.body as z.infer<typeof v.createArtistBody>);
    await audit(req, 'artist.create', { type: 'artist', id: dto.id });
    created(res, dto);
  }),
  createAlbum: asyncHandler(async (req, res) => {
    const dto = await catalogAdminService.createAlbum(req.validated.body as z.infer<typeof v.createAlbumBody>);
    await audit(req, 'album.create', { type: 'album', id: dto.id });
    created(res, dto);
  }),
};
