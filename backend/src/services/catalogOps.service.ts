import type { z } from 'zod';
import { Album, Artist, Genre, Song, User } from '../models/index.js';
import { badRequest, forbidden, notFound } from '../utils/errors.js';
import { decodeCursor } from '../utils/pagination.js';
import { invalidate } from '../utils/cache.js';
import { catalogService, songPopulate, toAlbum, toArtist, toSong } from './catalog.service.js';
import type * as v from '../validators/admin.validators.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const artistBrief = 'name slug imageUrl verified';

async function page<T>(rows: any[], limit: number, map: (r: any) => T) {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  return { items: items.map(map), meta: { nextCursor: hasMore ? String(items.at(-1)._id) : null, limit } };
}

const adminArtist = (a: any) => ({ ...toArtist(a), status: a.status, ownerUserId: a.ownerUserId ? String(a.ownerUserId) : null, createdAt: a.createdAt });
const adminAlbum = (a: any) => ({ ...toAlbum(a), status: a.status });

/** The artist profile managed by this account, or 403 if the account has none. */
async function ownArtistId(userId: string): Promise<string> {
  const u = await User.findById(userId).select('artistId status').lean();
  if (!u?.artistId || u.status !== 'active') throw forbidden('Your account has no artist profile');
  return String(u.artistId);
}

export const catalogOpsService = {
  /* ---------------- admin ---------------- */
  async adminListArtists(q: z.infer<typeof v.adminArtistListQuery>) {
    const before = decodeCursor(q.cursor);
    const filter: Record<string, unknown> = { ...(q.status ? { status: q.status } : {}), ...(q.q ? { name: new RegExp(esc(q.q), 'i') } : {}), ...(before ? { _id: { $lt: before } } : {}) };
    return page(await Artist.find(filter).sort({ _id: -1 }).limit(q.limit + 1).lean(), q.limit, adminArtist);
  },

  async adminUpdateArtist(id: string, patch: z.infer<typeof v.updateArtistBody>) {
    const before = await Artist.findById(id).lean();
    if (!before) throw notFound('Artist');
    const after = await Artist.findByIdAndUpdate(id, { $set: patch }, { returnDocument: 'after', runValidators: true }).lean();
    return { before: { verified: before.verified, status: before.status, name: before.name }, after: adminArtist(after) };
  },

  async adminListAlbums(q: z.infer<typeof v.adminAlbumListQuery>) {
    const before = decodeCursor(q.cursor);
    const filter: Record<string, unknown> = { ...(q.status ? { status: q.status } : {}), ...(q.artistId ? { artistId: q.artistId } : {}), ...(before ? { _id: { $lt: before } } : {}) };
    return page(await Album.find(filter).sort({ _id: -1 }).limit(q.limit + 1).populate('artistId', artistBrief).lean(), q.limit, adminAlbum);
  },

  async adminUpdateAlbum(id: string, patch: z.infer<typeof v.updateAlbumBody>) {
    const before = await Album.findById(id).lean();
    if (!before) throw notFound('Album');
    const after = await Album.findByIdAndUpdate(id, { $set: patch }, { returnDocument: 'after', runValidators: true }).populate('artistId', artistBrief).lean();
    return { before: { status: before.status, title: before.title }, after: adminAlbum(after) };
  },

  async adminDeleteGenre(id: string) {
    if (await Song.exists({ genreIds: id }) || (await Album.exists({ genreIds: id }))) throw badRequest('Genre is still used by songs or albums');
    const del = await Genre.deleteOne({ _id: id });
    if (!del.deletedCount) throw notFound('Genre');
    await invalidate('genres');
  },

  /* ---------------- artist self-service ---------------- */
  async artistProfile(userId: string) {
    const a = await Artist.findById(await ownArtistId(userId)).lean();
    return adminArtist(a);
  },

  async artistUpdateProfile(userId: string, patch: z.infer<typeof v.artistSelfProfileBody>) {
    const id = await ownArtistId(userId);
    return adminArtist(await Artist.findByIdAndUpdate(id, { $set: patch }, { returnDocument: 'after', runValidators: true }).lean());
  },

  /** Own catalogue in every moderation state, so artists can follow their uploads from pending to approved. */
  async artistSongs(userId: string, q: z.infer<typeof v.artistSongQuery>) {
    const artistId = await ownArtistId(userId);
    const before = decodeCursor(q.cursor);
    const filter: Record<string, unknown> = { artistId, ...(q.status ? { status: q.status } : {}), ...(before ? { _id: { $lt: before } } : {}) };
    return page(await Song.find(filter).sort({ _id: -1 }).limit(q.limit + 1).populate(songPopulate).lean(), q.limit, (s) => toSong(s));
  },

  async artistAlbums(userId: string) {
    const artistId = await ownArtistId(userId);
    return (await Album.find({ artistId }).sort({ releaseDate: -1 }).limit(100).populate('artistId', artistBrief).lean()).map(adminAlbum);
  },

  /** Artists may create albums for themselves; they start pending so an admin reviews them like songs. */
  async artistCreateAlbum(userId: string, input: z.infer<typeof v.artistAlbumBody>) {
    const artistId = await ownArtistId(userId);
    if (input.genreIds.length && (await Genre.countDocuments({ _id: { $in: input.genreIds } })) !== new Set(input.genreIds).size) throw badRequest('One or more genres do not exist');
    const album = await Album.create({ ...input, artistId, status: 'pending' });
    await catalogService.refreshAlbumStats(album._id);
    return adminAlbum(album.toObject());
  },
};
