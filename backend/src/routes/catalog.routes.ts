import { Router } from 'express';
import { catalogController as c } from '../controllers/catalog.controller.js';
import { cleanupUploadOnError, songController } from '../controllers/song.controller.js';
import { stream, streamAuth, streamUrl } from '../controllers/stream.controller.js';
import { authenticate, requireRole } from '../middlewares/auth.js';
import { uploadAudio } from '../middlewares/upload.js';
import { validate } from '../middlewares/validate.js';
import * as v from '../validators/catalog.validators.js';

const idOnly = validate({ params: v.idParams });

export const songsRouter = Router();
// Streaming accepts a signed URL OR a bearer token, so it is registered before the blanket authenticate().
songsRouter.get('/:id/stream', idOnly, streamAuth, stream);
songsRouter.use(authenticate);
songsRouter.get('/', validate({ query: v.songListQuery }), c.listSongs);
songsRouter.post('/', requireRole('artist', 'admin'), uploadAudio, validate({ body: v.createSongBody }), songController.create, cleanupUploadOnError);
songsRouter.get('/:id', idOnly, c.getSong);
songsRouter.get('/:id/stream-url', validate({ params: v.idParams, query: v.streamUrlQuery }), streamUrl);
songsRouter.get('/:id/share', idOnly, c.shareSong);
songsRouter.patch('/:id', requireRole('artist', 'admin'), validate({ params: v.idParams, body: v.updateSongBody }), songController.update);
songsRouter.delete('/:id', requireRole('artist', 'admin'), idOnly, songController.remove);

export const albumsRouter = Router();
albumsRouter.use(authenticate);
albumsRouter.get('/', validate({ query: v.albumListQuery }), c.listAlbums);
albumsRouter.get('/:id', idOnly, c.getAlbum);
albumsRouter.get('/:id/share', idOnly, c.shareAlbum);

export const artistsRouter = Router();
artistsRouter.use(authenticate);
artistsRouter.get('/', validate({ query: v.artistListQuery }), c.listArtists);
artistsRouter.get('/:id', idOnly, c.getArtist);
artistsRouter.post('/:id/follow', idOnly, c.followArtist);
artistsRouter.delete('/:id/follow', idOnly, c.unfollowArtist);

export const genresRouter = Router();
genresRouter.use(authenticate);
genresRouter.get('/', c.listGenres);
