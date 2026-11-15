import { Router } from 'express';
import { adminController as a } from '../controllers/admin.controller.js';
import { cleanupUploadOnError, songController } from '../controllers/song.controller.js';
import { authenticate, requireRole } from '../middlewares/auth.js';
import { uploadAudio } from '../middlewares/upload.js';
import { validate } from '../middlewares/validate.js';
import { mountAdminOps } from './ops.routes.js';
import * as v from '../validators/catalog.validators.js';

export const adminRouter = Router();
adminRouter.use(authenticate, requireRole('admin'));
mountAdminOps(adminRouter);

adminRouter.get('/songs', validate({ query: v.adminSongListQuery }), songController.adminList);
adminRouter.post('/songs', uploadAudio, validate({ body: v.createSongBody }), songController.create, cleanupUploadOnError);
adminRouter.patch('/songs/:id', validate({ params: v.idParams, body: v.adminUpdateSongBody }), songController.update);
adminRouter.delete('/songs/:id', validate({ params: v.idParams }), songController.remove);

adminRouter.post('/genres', validate({ body: v.createGenreBody }), a.createGenre);
adminRouter.post('/artists', validate({ body: v.createArtistBody }), a.createArtist);
adminRouter.post('/albums', validate({ body: v.createAlbumBody }), a.createAlbum);
