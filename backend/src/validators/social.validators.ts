import { z } from 'zod';
import { objectId } from './catalog.validators.js';

const limit = z.coerce.number().int().min(1).max(50).default(20);
const cursor = z.string().max(200).optional();
export const pageQuery = z.object({ limit, cursor });
export const idParams = z.object({ id: objectId });

export const notificationQuery = z.object({ limit, cursor, unread: z.enum(['true', 'false']).default('false').transform((v) => v === 'true') });
export const prefsBody = z
  .object({ push: z.boolean(), email: z.boolean(), newRelease: z.boolean(), follower: z.boolean(), collaboration: z.boolean(), recommendation: z.boolean() })
  .partial()
  .strict()
  .refine((o) => Object.keys(o).length > 0, 'Provide at least one preference');
export const fcmBody = z.object({ deviceId: z.string().min(8).max(128), platform: z.enum(['android', 'ios', 'web']), fcmToken: z.string().min(20).max(4096), name: z.string().max(80).optional() }).strict();
export const deviceParams = z.object({ deviceId: z.string().min(8).max(128) });

const deviceId = z.string().min(8).max(128);
export const downloadBody = z
  .object({
    target: z.object({ type: z.enum(['song', 'album', 'playlist']), id: objectId }),
    deviceId,
    quality: z.enum(['normal', 'high']).default('normal'),
  })
  .strict();
export const downloadListQuery = z.object({ deviceId: deviceId.optional() });
export const downloadCompleteBody = z.object({ sizeBytes: z.number().int().min(1).max(500_000_000).optional() }).strict();
export const downloadSyncBody = z.object({ deviceId }).strict();
export const downloadClearQuery = z.object({ deviceId });
