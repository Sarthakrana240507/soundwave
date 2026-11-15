import { Router } from 'express';
import { historyController as h, libraryController as l, playlistController as p } from '../controllers/library.controller.js';
import { authenticate } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import * as v from '../validators/library.validators.js';

export const playlistsRouter = Router();
playlistsRouter.use(authenticate);
playlistsRouter.get('/', validate({ query: v.playlistListQuery }), p.list);
playlistsRouter.post('/', validate({ body: v.createPlaylistBody }), p.create);
playlistsRouter.get('/:id', validate({ params: v.playlistIdParams }), p.get);
playlistsRouter.patch('/:id', validate({ params: v.playlistIdParams, body: v.updatePlaylistBody }), p.update);
playlistsRouter.delete('/:id', validate({ params: v.playlistIdParams }), p.remove);
playlistsRouter.post('/:id/songs', validate({ params: v.playlistIdParams, body: v.addSongsBody }), p.addSongs);
playlistsRouter.patch('/:id/songs/order', validate({ params: v.playlistIdParams, body: v.reorderBody }), p.reorder);
playlistsRouter.delete('/:id/songs/:songId', validate({ params: v.playlistSongParams, query: v.removeSongQuery }), p.removeSong);
playlistsRouter.get('/:id/history', validate({ params: v.playlistIdParams }), p.history);
playlistsRouter.post('/:id/duplicate', validate({ params: v.playlistIdParams }), p.duplicate);
playlistsRouter.get('/:id/share', validate({ params: v.playlistIdParams }), p.share);
playlistsRouter.post('/:id/follow', validate({ params: v.playlistIdParams }), p.follow);
playlistsRouter.delete('/:id/follow', validate({ params: v.playlistIdParams }), p.unfollow);
playlistsRouter.post('/:id/collaborators', validate({ params: v.playlistIdParams, body: v.collaboratorBody }), p.addCollaborator);
playlistsRouter.delete('/:id/collaborators/:userId', validate({ params: v.playlistUserParams }), p.removeCollaborator);

export const libraryRouter = Router();
libraryRouter.use(authenticate);
libraryRouter.get('/', l.overview);
libraryRouter.get('/liked-songs', validate({ query: v.pageQuery }), l.likedSongs);
libraryRouter.get('/albums', validate({ query: v.pageQuery }), l.albums);
libraryRouter.get('/artists', validate({ query: v.pageQuery }), l.artists);
libraryRouter.post('/likes', validate({ body: v.likeBody }), l.like);
libraryRouter.delete('/likes/:type/:id', validate({ params: v.likeParams }), l.unlike);

export const historyRouter = Router();
historyRouter.use(authenticate);
historyRouter.get('/', validate({ query: v.pageQuery }), h.list);
historyRouter.get('/recent', h.recent);
historyRouter.post('/', validate({ body: v.historyBody }), h.record);
historyRouter.delete('/', validate({ query: v.historyDeleteQuery }), h.clear);
