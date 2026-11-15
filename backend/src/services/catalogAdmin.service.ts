import { randomBytes } from 'node:crypto';
import type { z } from 'zod';
import { Album, Artist, Genre, User } from '../models/index.js';
import { invalidate } from '../utils/cache.js';
import { badRequest, conflict } from '../utils/errors.js';
import { slugify } from '../utils/slug.js';
import { toAlbum, toArtist } from './catalog.service.js';
import type { createAlbumBody, createArtistBody, createGenreBody } from '../validators/catalog.validators.js';

/** Insert with a unique slug; on collision retry once with a random suffix. */
async function withUniqueSlug<T>(name: string, insert: (slug: string) => Promise<T>): Promise<T> {
  const base = slugify(name);
  try {
    return await insert(base);
  } catch (e) {
    if ((e as { code?: number }).code !== 11000) throw e;
    return insert(`${base}-${randomBytes(3).toString('hex')}`);
  }
}

export const catalogAdminService = {
  async createGenre(input: z.infer<typeof createGenreBody>) {
    try {
      const g = await Genre.create({ ...input, slug: slugify(input.name) });
      await invalidate('genres');
      return { id: String(g._id), name: g.name, slug: g.slug, color: g.color ?? null, imageUrl: g.imageUrl ?? null };
    } catch (e) {
      if ((e as { code?: number }).code === 11000) throw conflict('Genre already exists');
      throw e;
    }
  },

  async createArtist(input: z.infer<typeof createArtistBody>) {
    const { ownerUserId, genreIds, ...rest } = input;
    if (ownerUserId) {
      const owner = await User.findById(ownerUserId);
      if (!owner) throw badRequest('Owner user does not exist');
      if (owner.artistId) throw conflict('That user already manages an artist profile');
    }
    const artist = await withUniqueSlug(input.name, (slug) => Artist.create({ ...rest, genres: genreIds, slug, ownerUserId, status: 'approved' }));
    if (ownerUserId) await User.updateOne({ _id: ownerUserId }, { $set: { artistId: artist._id, role: 'artist' } });
    return toArtist(artist.toObject());
  },

  async createAlbum(input: z.infer<typeof createAlbumBody>) {
    if (!(await Artist.exists({ _id: input.artistId }))) throw badRequest('Artist does not exist');
    const album = await Album.create({ ...input, status: 'approved' });
    return toAlbum(album.toObject());
  },
};
