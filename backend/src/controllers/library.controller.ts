import type { Request } from 'express';
import type { z } from 'zod';
import { historyService } from '../services/history.service.js';
import { libraryService } from '../services/library.service.js';
import { playlistService as p } from '../services/playlist.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { created, ok } from '../utils/response.js';
import type * as v from '../validators/library.validators.js';

const uid = (r: Request) => r.user!.id;
const params = (r: Request) => r.validated.params as { id: string; songId?: string; userId?: string; type?: 'song' | 'album' };
const body = <T>(r: Request) => r.validated.body as T;
const query = <T>(r: Request) => r.validated.query as T;
type Page = z.infer<typeof v.pageQuery>;

export const playlistController = {
  create: asyncHandler(async (req, res) => created(res, await p.create(uid(req), body(req)))),
  list: asyncHandler(async (req, res) => {
    const { items, meta } = await p.list(uid(req), query(req));
    ok(res, items, meta);
  }),
  get: asyncHandler(async (req, res) => ok(res, await p.get(params(req).id, uid(req)))),
  update: asyncHandler(async (req, res) => ok(res, await p.update(params(req).id, uid(req), body(req)))),
  remove: asyncHandler(async (req, res) => {
    await p.remove(params(req).id, uid(req));
    ok(res, { deleted: true });
  }),
  addSongs: asyncHandler(async (req, res) => {
    const b = body<z.infer<typeof v.addSongsBody>>(req);
    ok(res, await p.addSongs(params(req).id, uid(req), b.songIds, b.expectedVersion));
  }),
  removeSong: asyncHandler(async (req, res) =>
    ok(res, await p.removeSong(params(req).id, uid(req), params(req).songId!, query<z.infer<typeof v.removeSongQuery>>(req).expectedVersion)),
  ),
  reorder: asyncHandler(async (req, res) => {
    const b = body<z.infer<typeof v.reorderBody>>(req);
    ok(res, await p.reorder(params(req).id, uid(req), b.songIds, b.expectedVersion));
  }),
  history: asyncHandler(async (req, res) => ok(res, await p.history(params(req).id, uid(req)))),
  duplicate: asyncHandler(async (req, res) => created(res, await p.duplicate(params(req).id, uid(req)))),
  follow: asyncHandler(async (req, res) => ok(res, await p.follow(params(req).id, uid(req), true))),
  unfollow: asyncHandler(async (req, res) => ok(res, await p.follow(params(req).id, uid(req), false))),
  addCollaborator: asyncHandler(async (req, res) => created(res, await p.addCollaborator(params(req).id, uid(req), body(req)))),
  removeCollaborator: asyncHandler(async (req, res) => {
    await p.removeCollaborator(params(req).id, uid(req), params(req).userId!);
    ok(res, { removed: true });
  }),
  share: asyncHandler(async (req, res) => ok(res, await p.share(params(req).id, uid(req)))),
};

export const libraryController = {
  overview: asyncHandler(async (req, res) => ok(res, await libraryService.overview(uid(req)))),
  likedSongs: asyncHandler(async (req, res) => {
    const q = query<Page>(req);
    const { items, meta } = await libraryService.likedSongs(uid(req), q.limit, q.cursor);
    ok(res, items, meta);
  }),
  albums: asyncHandler(async (req, res) => {
    const q = query<Page>(req);
    const { items, meta } = await libraryService.savedAlbums(uid(req), q.limit, q.cursor);
    ok(res, items, meta);
  }),
  artists: asyncHandler(async (req, res) => {
    const q = query<Page>(req);
    const { items, meta } = await libraryService.followedArtists(uid(req), q.limit, q.cursor);
    ok(res, items, meta);
  }),
  like: asyncHandler(async (req, res) => ok(res, await libraryService.like(uid(req), body(req)))),
  unlike: asyncHandler(async (req, res) => ok(res, await libraryService.unlike(uid(req), params(req).type!, params(req).id))),
};

export const historyController = {
  record: asyncHandler(async (req, res) => created(res, await historyService.record(uid(req), body(req)))),
  list: asyncHandler(async (req, res) => {
    const q = query<Page>(req);
    const { items, meta } = await historyService.list(uid(req), q.limit, q.cursor);
    ok(res, items, meta);
  }),
  recent: asyncHandler(async (req, res) => ok(res, await historyService.recent(uid(req)))),
  clear: asyncHandler(async (req, res) => ok(res, await historyService.clear(uid(req), query<{ songId?: string }>(req).songId))),
};
