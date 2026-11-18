import { SkipLog } from '../models/index.js';
import { AppError } from '../utils/errors.js';
import { entitlementsFor, type Plan } from './entitlement.service.js';

const HOUR = 3_600_000;

/**
 * Free plans may skip `skipsPerHour` times in any rolling hour. A skip is recorded when the client asks for the next track's
 * stream link with `reason=skip`. Insert first, then count: two simultaneous skips cannot both slip under the limit
 * (the loser is removed again). Plans with no limit are never recorded.
 *
 * Honest limit of this design: a modified client can simply not say `reason=skip`. That only costs it the "I pressed next"
 * label, since choosing a specific song to play is still allowed; the limit stops the app's own Next/skip behaviour.
 */
export async function recordSkip(userId: string, plan: Plan): Promise<{ limit: number | null; remaining: number | null }> {
  const limit = entitlementsFor(plan).skipsPerHour;
  if (limit === null) return { limit: null, remaining: null };
  const since = new Date(Date.now() - HOUR);
  const row = await SkipLog.create({ userId });
  const recent = await SkipLog.find({ userId, at: { $gte: since } }).sort({ at: 1 }).select('at').lean();
  if (recent.length > limit) {
    await SkipLog.deleteOne({ _id: row._id });
    const resetsAt = new Date(recent[0]!.at.getTime() + HOUR);
    throw new AppError(429, 'SKIP_LIMIT_REACHED', `You have used all ${limit} skips for this hour`, { limit, resetsAt: resetsAt.toISOString() });
  }
  return { limit, remaining: limit - recent.length };
}
