import { ActivityEvent, User } from '../models/index.js';
import { logger } from '../utils/logger.js';

type AType = 'played' | 'liked' | 'followed' | 'created_playlist' | 'shared' | 'joined_room';
const LISTENING_TYPES: AType[] = ['played', 'liked'];

/** Records an event with visibility derived from the user's privacy settings. Never fails the caller. */
export async function recordActivity(userId: string, type: AType, targetType: 'song' | 'album' | 'artist' | 'playlist' | 'user' | 'room', targetId: string | import('mongoose').Types.ObjectId) {
  try {
    const u = await User.findById(userId).select('privacy').lean();
    const hidden = u?.privacy?.hideListeningActivity && LISTENING_TYPES.includes(type);
    await ActivityEvent.create({ userId, type, targetType, targetId, visibility: hidden ? 'private' : 'public' });
  } catch (err) {
    logger.warn({ err, type }, 'Failed to record activity');
  }
}
