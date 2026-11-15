import { z } from 'zod';
import { objectId } from './catalog.validators.js';

const limit = z.coerce.number().int().min(1).max(50).default(20);
const cursor = z.string().max(200).optional();
export const pageQuery = z.object({ limit, cursor });

export const playlistIdParams = z.object({ id: objectId });
export const playlistSongParams = z.object({ id: objectId, songId: objectId });
export const playlistUserParams = z.object({ id: objectId, userId: objectId });
const expectedVersion = z.number().int().min(1).optional();

export const createPlaylistBody = z
  .object({
    name: z.string().trim().min(1).max(100),
    description: z.string().max(500).optional(),
    visibility: z.enum(['public', 'private']).default('private'),
    coverUrl: z.string().url().max(500).optional(),
  })
  .strict();
export const updatePlaylistBody = z
  .object({
    name: z.string().trim().min(1).max(100),
    description: z.string().max(500),
    visibility: z.enum(['public', 'private']),
    coverUrl: z.string().url().max(500),
    expectedVersion,
  })
  .partial()
  .strict();
export const addSongsBody = z.object({ songIds: z.array(objectId).min(1).max(100), expectedVersion }).strict();
export const removeSongQuery = z.object({ expectedVersion: z.coerce.number().int().min(1).optional() });
export const reorderBody = z.object({ songIds: z.array(objectId).min(1).max(1000), expectedVersion }).strict();
export const collaboratorBody = z.object({ userId: objectId, permission: z.enum(['view', 'edit']).default('edit') }).strict();
export const playlistListQuery = z.object({ limit, cursor, scope: z.enum(['mine', 'followed', 'featured']).default('mine') });

export const likeBody = z.object({ targetType: z.enum(['song', 'album']), targetId: objectId }).strict();
export const likeParams = z.object({ type: z.enum(['song', 'album']), id: objectId });

export const historyBody = z
  .object({
    songId: objectId,
    listenedSec: z.number().min(0).max(14_400),
    completed: z.boolean().default(false),
    skipped: z.boolean().default(false),
    source: z.enum(['home', 'search', 'playlist', 'album', 'artist', 'room', 'radio', 'recommendation']).default('home'),
    positionSec: z.number().min(0).max(14_400).default(0),
    clientEventId: z.string().min(8).max(64).optional(),
    playedAt: z.coerce.date().optional(),
  })
  .strict();
export const historyDeleteQuery = z.object({ songId: objectId.optional() });
