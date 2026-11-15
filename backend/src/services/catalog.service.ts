import { Types } from 'mongoose';
import { env } from '../config/env.js';
import { cached } from '../utils/cache.js';
import { Album, Artist, Follow, Genre, Song } from '../models/index.js';
import { AppError, notFound } from '../utils/errors.js';
import { keysetFilter, keysetResult } from '../utils/keyset.js';

/* eslint-disable @typescript-eslint/no-explicit-any -- lean() docs with populated refs are loosely typed */
const artistBrief = 'name slug imageUrl verified';

export const toArtistBrief = (a: any) => (a && a._id ? { id: String(a._id), name: a.name, slug: a.slug, imageUrl: a.imageUrl ?? null, verified: !!a.verified } : a ? { id: String(a) } : null);

export const toSong = (s: any, detail = false) => ({
  id: String(s._id),
  title: s.title,
  artist: toArtistBrief(s.artistId),
  album: s.albumId?._id ? { id: String(s.albumId._id), title: s.albumId.title, coverUrl: s.albumId.coverUrl ?? null } : s.albumId ? { id: String(s.albumId) } : null,
  trackNumber: s.trackNumber ?? null,
  genreIds: (s.genreIds ?? []).map(String),
  durationSec: s.durationSec,
  coverUrl: s.coverUrl ?? s.albumId?.coverUrl ?? null,
  explicit: s.explicit,
  premiumOnly: s.premiumOnly,
  license: s.license,
  playCount: s.playCount,
  likeCount: s.likeCount,
  status: s.status,
  releasedAt: s.releasedAt,
  mimeType: s.audio?.mimeType,
  ...(detail ? { lyrics: s.lyrics ?? [] } : {}),
});

export const toAlbum = (a: any) => ({
  id: String(a._id),
  title: a.title,
  artist: toArtistBrief(a.artistId),
  coverUrl: a.coverUrl ?? null,
  releaseDate: a.releaseDate,
  type: a.type,
  genreIds: (a.genreIds ?? []).map(String),
  trackCount: a.trackCount,
  durationSec: a.durationSec,
  saveCount: a.saveCount,
});

export const toArtist = (a: any) => ({
  id: String(a._id),
  name: a.name,
  slug: a.slug,
  bio: a.bio ?? null,
  imageUrl: a.imageUrl ?? null,
  verified: a.verified,
  genreIds: (a.genreIds ?? a.genres ?? []).map(String),
  followerCount: a.followerCount,
  monthlyListeners: a.monthlyListeners,
});

export const songPopulate = [
  { path: 'artistId', select: artistBrief },
  { path: 'albumId', select: 'title coverUrl' },
];

export const catalogService = {
  async listSongs(q: { limit: number; cursor?: string; sort: 'new' | 'popular'; genreId?: string; artistId?: string; albumId?: string }) {
    const field = q.sort === 'popular' ? 'playCount' : 'releasedAt';
    const filter: Record<string, unknown> = { status: 'approved', ...keysetFilter(field, q.cursor, q.sort === 'popular' ? 'number' : 'date') };
    if (q.genreId) filter.genreIds = q.genreId;
    if (q.artistId) filter.artistId = q.artistId;
    if (q.albumId) filter.albumId = q.albumId;
    const rows = await Song.find(filter).sort({ [field]: -1, _id: -1 }).limit(q.limit + 1).populate(songPopulate).lean();
    const page = keysetResult(rows as any[], q.limit, field as any);
    return { items: page.items.map((s) => toSong(s)), meta: page.meta };
  },

  /** Non-approved songs are visible only to admins and the owning artist. */
  async getSong(id: string, viewer: { role: string; artistId?: string }) {
    const s: any = await Song.findById(id).populate(songPopulate).lean();
    if (!s) throw notFound('Song');
    const ownerId = String(s.artistId?._id ?? s.artistId);
    const privileged = viewer.role === 'admin' || (viewer.role === 'artist' && viewer.artistId === ownerId);
    if (s.status !== 'approved' && !privileged) throw notFound('Song');
    return toSong(s, true);
  },

  async listAlbums(q: { limit: number; cursor?: string; artistId?: string; genreId?: string }) {
    const filter: Record<string, unknown> = { status: 'approved', ...keysetFilter('releaseDate', q.cursor, 'date') };
    if (q.artistId) filter.artistId = q.artistId;
    if (q.genreId) filter.genreIds = q.genreId;
    const rows = await Album.find(filter).sort({ releaseDate: -1, _id: -1 }).limit(q.limit + 1).populate('artistId', artistBrief).lean();
    const page = keysetResult(rows as any[], q.limit, 'releaseDate');
    return { items: page.items.map(toAlbum), meta: page.meta };
  },

  async getAlbum(id: string) {
    const a: any = await Album.findOne({ _id: id, status: 'approved' }).populate('artistId', artistBrief).lean();
    if (!a) throw notFound('Album');
    const tracks = await Song.find({ albumId: id, status: 'approved' }).sort({ trackNumber: 1, _id: 1 }).populate(songPopulate).lean();
    return { ...toAlbum(a), tracks: tracks.map((t) => toSong(t)) };
  },

  async listArtists(q: { limit: number; cursor?: string }) {
    const filter: Record<string, unknown> = { status: 'approved', ...keysetFilter('followerCount', q.cursor, 'number') };
    const rows = await Artist.find(filter).sort({ followerCount: -1, _id: -1 }).limit(q.limit + 1).lean();
    const page = keysetResult(rows as any[], q.limit, 'followerCount');
    return { items: page.items.map(toArtist), meta: page.meta };
  },

  async getArtist(id: string, viewerId: string) {
    const a: any = await Artist.findOne({ _id: id, status: 'approved' }).lean();
    if (!a) throw notFound('Artist');
    const [popular, albums, following] = await Promise.all([
      Song.find({ artistId: id, status: 'approved' }).sort({ playCount: -1, _id: -1 }).limit(10).populate(songPopulate).lean(),
      Album.find({ artistId: id, status: 'approved' }).sort({ releaseDate: -1 }).limit(20).populate('artistId', artistBrief).lean(),
      Follow.exists({ followerId: viewerId, targetType: 'artist', targetId: id }),
    ]);
    return { ...toArtist(a), isFollowing: !!following, popularSongs: popular.map((s) => toSong(s)), albums: albums.map(toAlbum) };
  },

  async shareLink(type: 'song' | 'album', id: string) {
    const exists = type === 'song' ? await Song.exists({ _id: id, status: 'approved' }) : await Album.exists({ _id: id, status: 'approved' });
    if (!exists) throw notFound(type === 'song' ? 'Song' : 'Album');
    return { url: `${env.APP_WEB_URL}/${type}/${id}` };
  },

  listGenres: () => cached('genres', 600, () => catalogService.loadGenres()),

  async loadGenres() {
    const rows = await Genre.find().sort({ name: 1 }).lean();
    return rows.map((g: any) => ({ id: String(g._id), name: g.name, slug: g.slug, color: g.color ?? null, imageUrl: g.imageUrl ?? null }));
  },

  async followArtist(userId: string, artistId: string) {
    if (!(await Artist.exists({ _id: artistId, status: 'approved' }))) throw notFound('Artist');
    try {
      await Follow.create({ followerId: userId, targetType: 'artist', targetId: artistId });
    } catch (e: any) {
      if (e?.code === 11000) return { following: true, changed: false }; // idempotent; counter untouched
      throw e;
    }
    await Artist.updateOne({ _id: artistId }, { $inc: { followerCount: 1 } });
    return { following: true, changed: true };
  },

  async unfollowArtist(userId: string, artistId: string) {
    const del = await Follow.deleteOne({ followerId: userId, targetType: 'artist', targetId: artistId });
    if (del.deletedCount) await Artist.updateOne({ _id: artistId, followerCount: { $gt: 0 } }, { $inc: { followerCount: -1 } });
    return { following: false, changed: del.deletedCount > 0 };
  },

  async refreshAlbumStats(albumId: unknown) {
    if (!albumId) return;
    const [agg] = await Song.aggregate([
      { $match: { albumId: new Types.ObjectId(String(albumId)), status: 'approved' } },
      { $group: { _id: null, n: { $sum: 1 }, d: { $sum: '$durationSec' } } },
    ]);
    await Album.updateOne({ _id: albumId }, { $set: { trackCount: agg?.n ?? 0, durationSec: agg?.d ?? 0 } });
  },
};

export { AppError };
