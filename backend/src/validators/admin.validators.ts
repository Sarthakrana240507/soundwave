import { z } from 'zod';
import { objectId } from './catalog.validators.js';

const limit = z.coerce.number().int().min(1).max(100).default(25);
const cursor = z.string().max(40).optional();

export const analyticsQuery = z.object({ days: z.coerce.number().int().min(1).max(365).default(30) });
export const userListQuery = z.object({ q: z.string().trim().max(100).optional(), role: z.enum(['user', 'artist', 'admin']).optional(), status: z.enum(['active', 'suspended', 'deleted']).optional(), limit, cursor });
export const updateUserBody = z.object({ status: z.enum(['active', 'suspended']), role: z.enum(['user', 'artist', 'admin']) }).partial().strict().refine((o) => Object.keys(o).length > 0, 'Provide status and/or role');
export const grantPlanBody = z.object({ plan: z.enum(['free', 'premium', 'family', 'student']), days: z.number().int().min(1).max(3650).optional() }).strict();
export const reportBody = z.object({ targetType: z.enum(['song', 'playlist', 'user', 'comment']), targetId: objectId, reason: z.enum(['spam', 'inappropriate', 'copyright', 'harassment', 'other']), details: z.string().trim().max(1000).optional() }).strict();
export const reportListQuery = z.object({ status: z.enum(['open', 'resolved', 'dismissed']).optional(), limit, cursor });
export const resolveReportBody = z.object({ status: z.enum(['resolved', 'dismissed']), resolution: z.string().trim().max(500).optional(), removeContent: z.boolean().optional() }).strict();
export const auditQuery = z.object({ action: z.string().max(80).optional(), actorId: objectId.optional(), limit, cursor });
export const pageQuery = z.object({ limit, cursor });
