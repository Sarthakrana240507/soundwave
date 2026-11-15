import { Types } from 'mongoose';
import type { z } from 'zod';
import { Album, Artist, Follow, Like, Playlist, Song } from '../models/index.js';
import { notFound } from '../utils/errors.js';
import { decodeCursor } from '../utils/pagination.js';
import { recordActivity } from './activity.service.js';
import { songPopulate, toAlbum, toArtist, toSong } from './catalog.service.js';
import type { likeBody } from '../validators/library.validators.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Target = z.infer<typeof likeBody>;
const model = { song: Song, album: Album } as const;
const counter = { song: 'likeCount', album: 'saveCount' } as const;

async function page(userId: string, type: 'song' | 'album', limit: number, cursor?: string) {
  const before = decodeCursor(cursor);
  const filter: Record<string, unknown> = { userId, targetType: type, ...(before ? { _id: { $lt: before } } : {}) };
  const likes = await Like.find(filter)
    .sort({ _id: -1 }).limit(limit + 1).lean();
  const hasMore = likes.length > limit;
  const slice = hasMore ? likes.slice(0, limit) : likes;
  return { slice, nextCursor: hasMore ? String(slice.at(-1)!._id) : null };
}

export const libraryService = {
  async like(userId: string, t: Target) {
    if (!(await (model[t.targetType] as any).exists({ _id: t.targetId, status: 'approved' }))) throw notFound(t.targetType);
    try {
      await Like.create({ userId, targetType: t.targetType, targetId: t.targetId });
    } catch (e: any) {
      if (e?.code === 11000) return { liked: true, changed: false }; // idempotent; counter untouched
      throw e;
    }
    await (model[t.targetType] as any).updateOne({ _id: t.targetId }, { $inc: { [counter[t.targetType]]: 1 } });
    if (t.targetType === 'song') await recordActivity(userId, 'liked', 'song', t.targetId);
    return { liked: true, changed: true };
  },

  async unlike(userId: string, type: 'song' | 'album', id: string) {
    const del = await Like.deleteOne({ userId, targetType: type, targetId: id });
    if (del.deletedCount) await (model[type] as any).updateOne({ _id: id, [counter[type]]: { $gt: 0 } }, { $inc: { [counter[type]]: -1 } });
    return { liked: false, changed: del.deletedCount > 0 };
  },

  async likedSongs(userId: string, limit: number, cursor?: string) {
    const { slice, nextCursor } = await page(userId, 'song', limit, cursor);
    const songs: any[] = await Song.find({ _id: { $in: slice.map((l) => l.targetId) }, status: 'approved' }).populate(songPopulate).lean();
    const byId = new Map(songs.map((s) => [String(s._id), s]));
    const items = slice.map((l) => ({ s: byId.get(String(l.targetId)), l })).filter((x) => x.s).map((x) => ({ ...toSong(x.s), likedAt: (x.l as any).createdAt }));
    return { items, meta: { nextCursor, limit } };
  },

  async savedAlbums(userId: string, limit: number, cursor?: string) {
    const { slice, nextCursor } = await page(userId, 'album', limit, cursor);
    const albums: any[] = await Album.find({ _id: { $in: slice.map((l) => l.targetId) }, status: 'approved' }).populate('artistId', 'name slug imageUrl verified').lean();
    const byId = new Map(albums.map((a) => [String(a._id), a]));
    return { items: slice.map((l) => byId.get(String(l.targetId))).filter(Boolean).map(toAlbum), meta: { nextCursor, limit } };
  },

  async followedArtists(userId: string, limit: number, cursor?: string) {
    const before = decodeCursor(cursor);
    const rows = await Follow.find({ followerId: userId, targetType: 'artist', ...(before ? { _id: { $lt: before } } : {}) }).sort({ _id: -1 }).limit(limit + 1).lean();
    const hasMore = rows.length > limit;
    const slice = hasMore ? rows.slice(0, limit) : rows;
    const artists: any[] = await Artist.find({ _id: { $in: slice.map((r) => r.targetId) }, status: 'approved' }).lean();
    const byId = new Map(artists.map((a) => [String(a._id), a]));
    return { items: slice.map((r) => byId.get(String(r.targetId))).filter(Boolean).map(toArtist), meta: { nextCursor: hasMore ? String(slice.at(-1)!._id) : null, limit } };
  },

  async overview(userId: string) {
    const [likedSongs, savedAlbums, followedArtists, playlists, followedPlaylists] = await Promise.all([
      Like.countDocuments({ userId, targetType: 'song' }),
      Like.countDocuments({ userId, targetType: 'album' }),
      Follow.countDocuments({ followerId: userId, targetType: 'artist' }),
      Playlist.countDocuments({ $or: [{ ownerId: userId }, { 'collaborators.userId': userId }] }),
      Follow.countDocuments({ followerId: userId, targetType: 'playlist' }),
    ]);
    return { likedSongs, savedAlbums, followedArtists, playlists, followedPlaylists };
  },

  /** Which of these songs has the user liked? Lets clients render hearts without N requests. */
  async likedSet(userId: string, songIds: string[]) {
    const rows = await Like.find({ userId, targetType: 'song', targetId: { $in: songIds.map((s) => new Types.ObjectId(s)) } }).select('targetId').lean();
    return rows.map((r) => String(r.targetId));
  },
};
