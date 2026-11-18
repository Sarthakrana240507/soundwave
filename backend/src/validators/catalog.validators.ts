import { z } from 'zod';

export const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
// `reason=skip` marks a stream link requested because the user pressed Next/skip; free plans have an hourly allowance.
export const streamUrlQuery = z.object({ reason: z.enum(['skip']).optional() });
export const idParams = z.object({ id: objectId });

const limit = z.coerce.number().int().min(1).max(50).default(20);
const cursor = z.string().max(200).optional();

export const songListQuery = z.object({
  limit,
  cursor,
  sort: z.enum(['new', 'popular']).default('new'),
  genreId: objectId.optional(),
  artistId: objectId.optional(),
  albumId: objectId.optional(),
});
export const albumListQuery = z.object({ limit, cursor, artistId: objectId.optional(), genreId: objectId.optional() });
export const artistListQuery = z.object({ limit, cursor });
export const adminSongListQuery = z.object({
  limit,
  cursor,
  status: z.enum(['pending', 'approved', 'removed']).optional(),
  artistId: objectId.optional(),
});

/** multipart fields arrive as strings; coerce explicitly rather than trusting types. */
const bool = z.union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')]);
const idList = z
  .union([z.array(objectId), z.string().transform((s) => (s ? s.split(',').map((x) => x.trim()) : []))])
  .pipe(z.array(objectId).max(5));
const lyrics = z
  .union([z.array(z.object({ timeMs: z.number().int().min(0), text: z.string().max(300) })), z.string().transform((s) => JSON.parse(s))])
  .pipe(z.array(z.object({ timeMs: z.number().int().min(0), text: z.string().max(300) })).max(1000));

const songFields = {
  title: z.string().trim().min(1).max(200),
  albumId: objectId,
  trackNumber: z.coerce.number().int().min(1).max(999),
  genreIds: idList,
  explicit: bool,
  premiumOnly: bool,
  license: z.string().trim().min(2).max(120),
  coverUrl: z.string().url().max(500),
  lyrics,
};

export const createSongBody = z
  .object({
    ...songFields,
    durationSec: z.coerce.number().int().min(1).max(14_400),
    artistId: objectId.optional(), // honoured for admins only
  })
  .partial({ albumId: true, trackNumber: true, genreIds: true, explicit: true, premiumOnly: true, coverUrl: true, lyrics: true, artistId: true })
  .strict();

export const updateSongBody = z.object(songFields).partial().strict();
export const adminUpdateSongBody = z
  .object({ ...songFields, status: z.enum(['pending', 'approved', 'removed']) })
  .partial()
  .strict();

export const createArtistBody = z
  .object({
    name: z.string().trim().min(1).max(120),
    bio: z.string().max(4000).optional(),
    imageUrl: z.string().url().max(500).optional(),
    verified: z.boolean().default(false),
    genreIds: z.array(objectId).max(5).default([]),
    ownerUserId: objectId.optional(),
  })
  .strict();
export const createGenreBody = z
  .object({ name: z.string().trim().min(1).max(40), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(), imageUrl: z.string().url().optional() })
  .strict();
export const createAlbumBody = z
  .object({
    title: z.string().trim().min(1).max(200),
    artistId: objectId,
    coverUrl: z.string().url().max(500).optional(),
    releaseDate: z.coerce.date(),
    genreIds: z.array(objectId).max(5).default([]),
    type: z.enum(['album', 'single', 'ep']).default('album'),
  })
  .strict();
