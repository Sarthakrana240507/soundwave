import { Types } from 'mongoose';
import type { z } from 'zod';
import { Album, Artist, Genre, Song, User } from '../models/index.js';
import { badRequest, forbidden, notFound } from '../utils/errors.js';
import { catalogService, songPopulate, toSong } from './catalog.service.js';
import { announceRelease } from './notification.service.js';
import { storage } from './storage.service.js';
import type { adminUpdateSongBody, createSongBody } from '../validators/catalog.validators.js';

interface Actor {
  id: string;
  role: 'user' | 'artist' | 'admin';
}
type Upload = NonNullable<Express.Request['audioUpload']>;

async function actorArtistId(actor: Actor): Promise<string | undefined> {
  const u = await User.findById(actor.id).select('artistId status').lean();
  return u?.artistId ? String(u.artistId) : undefined;
}

async function assertRefs(artistId: string, albumId?: string, genreIds?: string[]) {
  if (albumId) {
    const album = await Album.findById(albumId).select('artistId').lean();
    if (!album) throw badRequest('Album does not exist');
    if (String(album.artistId) !== artistId) throw badRequest('Album belongs to a different artist');
  }
  if (genreIds?.length && (await Genre.countDocuments({ _id: { $in: genreIds } })) !== new Set(genreIds).size) {
    throw badRequest('One or more genres do not exist');
  }
}

async function loadOwned(songId: string, actor: Actor) {
  const song = await Song.findById(songId);
  if (!song) throw notFound('Song');
  if (actor.role !== 'admin') {
    const mine = await actorArtistId(actor);
    if (!mine || String(song.artistId) !== mine) throw notFound('Song'); // don't reveal others' drafts
  }
  return song;
}

export const songService = {
  async create(actor: Actor, input: z.infer<typeof createSongBody>, upload: Upload) {
    let artistId: string | undefined;
    if (actor.role === 'admin') {
      artistId = input.artistId;
      if (!artistId) throw badRequest('artistId is required when uploading as admin');
      if (!(await Artist.exists({ _id: artistId }))) throw badRequest('Artist does not exist');
    } else {
      artistId = await actorArtistId(actor);
      if (!artistId) throw forbidden('Your account has no artist profile');
    }
    await assertRefs(artistId, input.albumId, input.genreIds);

    const _id = new Types.ObjectId();
    const key = `audio/${_id}.${upload.ext}`;
    await storage.putFromFile(key, upload.path);
    try {
      const doc = await Song.create({
        _id,
        title: input.title,
        artistId,
        albumId: input.albumId,
        trackNumber: input.trackNumber,
        genreIds: input.genreIds ?? [],
        durationSec: input.durationSec,
        audio: { storage: storage.name, key, mimeType: upload.mime, sizeBytes: upload.size },
        coverUrl: input.coverUrl,
        lyrics: input.lyrics,
        explicit: input.explicit ?? false,
        premiumOnly: actor.role === 'admin' ? (input.premiumOnly ?? false) : false, // premium gating is an admin decision, on create as on update
        license: input.license,
        status: actor.role === 'admin' ? 'approved' : 'pending', // artist uploads need moderation
      });
      await catalogService.refreshAlbumStats(doc.albumId);
      if (doc.status === 'approved') await announceRelease(String(_id));
      const full = await Song.findById(_id).populate(songPopulate).lean();
      return toSong(full, true);
    } catch (e) {
      await storage.remove(key);
      throw e;
    }
  },

  async update(actor: Actor, songId: string, patch: z.infer<typeof adminUpdateSongBody>) {
    const song = await loadOwned(songId, actor);
    if (actor.role !== 'admin') {
      if ('status' in patch) throw forbidden('Only admins can change moderation status');
      if ('premiumOnly' in patch) throw forbidden('Only admins can change premium gating');
    }
    await assertRefs(String(song.artistId), patch.albumId, patch.genreIds);
    const before = song.albumId;
    const wasApproved = song.status === 'approved';
    song.set(patch);
    await song.save();
    if (!wasApproved && song.status === 'approved') await announceRelease(songId);
    await Promise.all([catalogService.refreshAlbumStats(song.albumId), before && String(before) !== String(song.albumId) ? catalogService.refreshAlbumStats(before) : undefined]);
    return toSong(await Song.findById(songId).populate(songPopulate).lean(), true);
  },

  /** Soft delete: playlists/history keep referential integrity; the file is removed from storage. */
  async remove(actor: Actor, songId: string) {
    const song = await Song.findById(songId).select('+audio.key');
    if (!song) throw notFound('Song');
    if (actor.role !== 'admin') await loadOwned(songId, actor);
    song.status = 'removed';
    await song.save();
    if (song.audio?.key) await storage.remove(song.audio.key);
    await catalogService.refreshAlbumStats(song.albumId);
  },

  async adminList(q: { limit: number; cursor?: string; status?: string; artistId?: string }) {
    const { keysetFilter, keysetResult } = await import('../utils/keyset.js');
    const filter: Record<string, unknown> = { ...keysetFilter('releasedAt', q.cursor, 'date') };
    if (q.status) filter.status = q.status;
    if (q.artistId) filter.artistId = q.artistId;
    const rows = await Song.find(filter).sort({ releasedAt: -1, _id: -1 }).limit(q.limit + 1).populate(songPopulate).lean();
    const page = keysetResult(rows, q.limit, 'releasedAt');
    return { items: page.items.map((s) => toSong(s)), meta: page.meta };
  },
};
