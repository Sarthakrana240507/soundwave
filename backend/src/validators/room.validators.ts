import { z } from 'zod';
import { objectId } from './catalog.validators.js';

export const roomCode = z.string().trim().toUpperCase().regex(/^[A-Z2-9]{6}$/, 'Invalid room code');
export const roomCodeParams = z.object({ code: roomCode });
export const createRoomBody = z.object({ name: z.string().trim().min(1).max(80) }).strict();
export const inviteBody = z.object({ userId: objectId }).strict();

// socket payloads
export const joinPayload = z.object({ code: roomCode });
export const controlPayload = z.discriminatedUnion('action', [
  z.object({ action: z.literal('play'), code: roomCode, positionMs: z.number().finite().min(0).max(4 * 3600_000).optional() }),
  z.object({ action: z.literal('pause'), code: roomCode, positionMs: z.number().finite().min(0).max(4 * 3600_000).optional() }),
  z.object({ action: z.literal('seek'), code: roomCode, positionMs: z.number().finite().min(0).max(4 * 3600_000) }),
  z.object({ action: z.literal('track'), code: roomCode, songId: objectId }),
  z.object({ action: z.literal('next'), code: roomCode }),
]);
export const queueAddPayload = z.object({ code: roomCode, songId: objectId });
export const queueRemovePayload = z.object({ code: roomCode, index: z.number().int().min(0).max(1000) });
export const playlistWatchPayload = z.object({ playlistId: objectId });
