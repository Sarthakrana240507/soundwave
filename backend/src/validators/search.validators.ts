import { z } from 'zod';
import { objectId } from './catalog.validators.js';

export const searchTypes = ['song', 'artist', 'album', 'playlist', 'genre', 'user'] as const;
export const searchQuery = z.object({
  q: z.string().trim().min(1).max(100),
  type: z.enum(['all', ...searchTypes]).default('all'),
  sort: z.enum(['relevance', 'popular', 'new']).default('relevance'),
  genreId: objectId.optional(),
  artistId: objectId.optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
  cursor: z.string().max(40).optional(),
  save: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
});
export const suggestQuery = z.object({ q: z.string().trim().min(1).max(100) });
