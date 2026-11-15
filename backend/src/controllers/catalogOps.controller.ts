import type { Request } from 'express';
import { audit } from '../services/audit.service.js';
import { catalogOpsService as c } from '../services/catalogOps.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { created, ok } from '../utils/response.js';

const uid = (r: Request) => r.user!.id;
const id = (r: Request) => (r.validated.params as { id: string }).id;
const q = <T>(r: Request) => r.validated.query as T;
const b = <T>(r: Request) => r.validated.body as T;

export const catalogOpsController = {
  adminListArtists: asyncHandler(async (req, res) => { const r = await c.adminListArtists(q(req)); ok(res, r.items, r.meta); }),
  adminUpdateArtist: asyncHandler(async (req, res) => {
    const r = await c.adminUpdateArtist(id(req), b(req));
    await audit(req, 'artist.update', { type: 'artist', id: id(req) }, r.before, b(req));
    ok(res, r.after);
  }),
  adminListAlbums: asyncHandler(async (req, res) => { const r = await c.adminListAlbums(q(req)); ok(res, r.items, r.meta); }),
  adminUpdateAlbum: asyncHandler(async (req, res) => {
    const r = await c.adminUpdateAlbum(id(req), b(req));
    await audit(req, 'album.update', { type: 'album', id: id(req) }, r.before, b(req));
    ok(res, r.after);
  }),
  adminDeleteGenre: asyncHandler(async (req, res) => {
    await c.adminDeleteGenre(id(req));
    await audit(req, 'genre.delete', { type: 'genre', id: id(req) });
    ok(res, { deleted: true });
  }),
  profile: asyncHandler(async (req, res) => ok(res, await c.artistProfile(uid(req)))),
  updateProfile: asyncHandler(async (req, res) => ok(res, await c.artistUpdateProfile(uid(req), b(req)))),
  songs: asyncHandler(async (req, res) => { const r = await c.artistSongs(uid(req), q(req)); ok(res, r.items, r.meta); }),
  albums: asyncHandler(async (req, res) => ok(res, await c.artistAlbums(uid(req)))),
  createAlbum: asyncHandler(async (req, res) => created(res, await c.artistCreateAlbum(uid(req), b(req)))),
};
