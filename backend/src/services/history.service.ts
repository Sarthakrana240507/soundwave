import { Types } from 'mongoose';
import type { z } from 'zod';
import { ActivityEvent, ListeningHistory, Song, User } from '../models/index.js';
import { notFound } from '../utils/errors.js';
import { decodeCursor } from '../utils/pagination.js';
import { songPopulate, toSong } from './catalog.service.js';
import type { historyBody } from '../validators/library.validators.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
const COUNT_AFTER_SEC = 30; // a "play" is >=30s or a completed track
const DEDUPE_WINDOW_MS = 30_000;

export const historyService = {
  /**
   * Records a listening event. Artist/genre are taken from the catalog (never the client). The event is idempotent via
   * clientEventId, and playCount is only bumped for genuine plays (rate-limited per user+song) so it can't be inflated.
   */
  async record(userId: string, input: z.infer<typeof historyBody>) {
    const song = await Song.findOne({ _id: input.songId, status: 'approved' }).select('artistId genreIds').lean();
    if (!song) throw notFound('Song');
    const playedAt = input.playedAt && input.playedAt.getTime() <= Date.now() + 60_000 ? input.playedAt : new Date();
    const isPlay = input.completed || input.listenedSec >= COUNT_AFTER_SEC;
    const isSkip = !isPlay && input.skipped;

    let counted = false;
    if (isPlay) {
      const recent = await ListeningHistory.exists({ userId, songId: song._id, counted: true, playedAt: { $gt: new Date(playedAt.getTime() - DEDUPE_WINDOW_MS) } });
      counted = !recent;
    }
    try {
      await ListeningHistory.create({
        userId, songId: song._id, artistId: song.artistId, genreIds: song.genreIds, playedAt, listenedSec: input.listenedSec,
        completed: input.completed, skipped: isSkip, source: input.source, positionSec: input.positionSec, clientEventId: input.clientEventId, counted,
      });
    } catch (e: any) {
      if (e?.code === 11000) return { recorded: false, duplicate: true }; // retry of an event we already have
      throw e;
    }
    if (counted) await Song.updateOne({ _id: song._id }, { $inc: { playCount: 1 } });
    else if (isSkip) await Song.updateOne({ _id: song._id }, { $inc: { skipCount: 1 } });

    if (counted) {
      const u = await User.findById(userId).select('privacy').lean();
      await ActivityEvent.create({
        userId, type: 'played', targetType: 'song', targetId: song._id, visibility: u?.privacy?.hideListeningActivity ? 'private' : 'public',
      });
    }
    return { recorded: true, duplicate: false, counted };
  },

  async list(userId: string, limit: number, cursor?: string) {
    const before = decodeCursor(cursor);
    const rows = await ListeningHistory.find({ userId, ...(before ? { _id: { $lt: before } } : {}) }).sort({ _id: -1 }).limit(limit + 1).lean();
    const hasMore = rows.length > limit;
    const slice = hasMore ? rows.slice(0, limit) : rows;
    const songs: any[] = await Song.find({ _id: { $in: slice.map((r) => r.songId) }, status: 'approved' }).populate(songPopulate).lean();
    const byId = new Map(songs.map((s) => [String(s._id), s]));
    const items = slice.filter((r) => byId.has(String(r.songId))).map((r) => ({
      id: String(r._id), song: toSong(byId.get(String(r.songId))), playedAt: r.playedAt, listenedSec: r.listenedSec, completed: r.completed, source: r.source,
    }));
    return { items, meta: { nextCursor: hasMore ? String(slice.at(-1)!._id) : null, limit } };
  },

  /** Distinct most-recent songs ("Recently played"), plus an unfinished flag for "Continue listening". */
  async recent(userId: string, limit = 20) {
    const rows = await ListeningHistory.aggregate([
      { $match: { userId: new Types.ObjectId(userId) } },
      { $sort: { playedAt: -1 } },
      { $group: { _id: '$songId', playedAt: { $first: '$playedAt' }, completed: { $first: '$completed' }, positionSec: { $first: '$positionSec' }, listenedSec: { $first: '$listenedSec' } } },
      { $sort: { playedAt: -1 } },
      { $limit: limit },
    ]);
    const songs: any[] = await Song.find({ _id: { $in: rows.map((r) => r._id) }, status: 'approved' }).populate(songPopulate).lean();
    const byId = new Map(songs.map((s) => [String(s._id), s]));
    return rows.filter((r) => byId.has(String(r._id))).map((r) => {
      const song = toSong(byId.get(String(r._id)));
      return { song, playedAt: r.playedAt, resumeAtSec: !r.completed && r.positionSec > 5 && r.positionSec < song.durationSec - 5 ? r.positionSec : null };
    });
  },

  async clear(userId: string, songId?: string) {
    const res = await ListeningHistory.deleteMany({ userId, ...(songId ? { songId } : {}) });
    return { deleted: res.deletedCount };
  },
};
