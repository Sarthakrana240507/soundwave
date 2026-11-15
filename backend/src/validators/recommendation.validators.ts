import { z } from 'zod';
import { objectId } from './catalog.validators.js';

export const recQuery = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  tzOffsetMin: z.coerce.number().int().min(-840).max(840).default(0),
});
export const feedbackBody = z.object({ songId: objectId, action: z.enum(['like', 'dislike', 'hide', 'play']) }).strict();
