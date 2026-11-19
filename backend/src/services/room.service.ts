import { randomInt } from 'node:crypto';
import { Types } from 'mongoose';
import { ListeningRoom, RoomParticipant, Song, User } from '../models/index.js';
import { AppError, badRequest, forbidden, notFound, tooMany } from '../utils/errors.js';
import { recordActivity } from './activity.service.js';
import { entitlementsFor } from './entitlement.service.js';
import { notify } from './notification.service.js';
import { AttemptLimiter } from '../utils/attemptLimiter.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
const MAX_QUEUE = 200;
const newCode = () => Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

export type Control =
  | { action: 'play'; positionMs?: number }
  | { action: 'pause'; positionMs?: number }
  | { action: 'seek'; positionMs: number }
  | { action: 'track'; songId: string }
  | { action: 'next' };

/** Where playback is *now*, derived from server state. Clients apply the same formula with a clock-offset correction. */
export function currentPositionMs(pb: { isPlaying: boolean; positionMs: number; updatedAtServer: Date }, now = Date.now()) {
  return pb.isPlaying ? pb.positionMs + Math.max(0, now - pb.updatedAtServer.getTime()) : pb.positionMs;
}

/** A room code is a capability (~30 bits), so unknown-code lookups are budgeted per user: 10 misses per 10 minutes. */
export const codeGuesses = new AttemptLimiter(10, 10 * 60_000);

/** Throws 429 if this user has used up their wrong-code budget. Call before looking a code up on a user's behalf. */
function guardGuessing(userId: string) {
  if (!codeGuesses.allowed(userId)) throw tooMany(`Too many unknown room codes. Try again in ${Math.ceil(codeGuesses.retryAfterSec(userId) / 60)} minute(s).`);
}

async function loadOpen(code: string, userId?: string) {
  if (userId) guardGuessing(userId);
  const room = await ListeningRoom.findOne({ code: code.toUpperCase() });
  if (!room) {
    if (userId) codeGuesses.fail(userId);
    throw notFound('Room');
  }
  if (room.status !== 'open') throw new AppError(410, 'ROOM_CLOSED', 'This room has been closed');
  return room;
}

async function requireMember(roomId: Types.ObjectId, userId: string) {
  const p = await RoomParticipant.findOne({ roomId, userId, online: true });
  if (!p) throw forbidden('Join the room first');
  return p;
}

const songBrief = (s: any) => ({ id: String(s._id), title: s.title, artist: s.artistId?.name ?? null, durationSec: s.durationSec, coverUrl: s.coverUrl ?? null });

export const roomService = {
  async create(userId: string, name: string) {
    const u = await User.findById(userId).select('plan status displayName').lean();
    if (!u || u.status !== 'active') throw forbidden('Account is not available');
    if (!entitlementsFor(u.plan).listeningRoomsHost) throw new AppError(403, 'PREMIUM_REQUIRED', 'Hosting a listening room requires Premium');
    for (let i = 0; i < 5; i++) {
      try {
        const room = await ListeningRoom.create({ code: newCode(), hostId: userId, name });
        await RoomParticipant.create({ roomId: room._id, userId, role: 'host' });
        await recordActivity(userId, 'joined_room', 'room', room._id);
        return roomService.snapshot(room.code);
      } catch (e) {
        if ((e as { code?: number }).code !== 11000) throw e; // code collision: retry
      }
    }
    throw new AppError(503, 'CODE_EXHAUSTED', 'Could not allocate a room code');
  },

  /** Full state for members; limited info for anyone else (so codes can't be used to peek). */
  async view(code: string, userId: string) {
    guardGuessing(userId);
    const room = await ListeningRoom.findOne({ code: code.toUpperCase() }).lean();
    if (!room) {
      codeGuesses.fail(userId);
      throw notFound('Room');
    }
    const member = await RoomParticipant.exists({ roomId: room._id, userId, online: true });
    if (member) return roomService.snapshot(code);
    const [host, count] = await Promise.all([User.findById(room.hostId).select('displayName').lean(), RoomParticipant.countDocuments({ roomId: room._id, online: true })]);
    return { code: room.code, name: room.name, status: room.status, host: { displayName: host?.displayName }, participantCount: count, member: false };
  },

  async snapshot(code: string) {
    const room: any = await ListeningRoom.findOne({ code: code.toUpperCase() }).lean();
    if (!room) throw notFound('Room');
    const ids = [...new Set([room.playback?.songId, ...room.queue.map((q: any) => q.songId)].filter(Boolean).map(String))];
    const [songs, parts, host] = await Promise.all([
      Song.find({ _id: { $in: ids } }).select('title artistId durationSec coverUrl').populate('artistId', 'name').lean(),
      RoomParticipant.find({ roomId: room._id }).populate('userId', 'displayName avatarUrl').lean(),
      User.findById(room.hostId).select('displayName').lean(),
    ]);
    const byId = new Map(songs.map((s: any) => [String(s._id), songBrief(s)]));
    const pb = room.playback ?? {};
    return {
      member: true,
      code: room.code, name: room.name, status: room.status, host: { id: String(room.hostId), displayName: host?.displayName },
      playback: { song: pb.songId ? byId.get(String(pb.songId)) ?? null : null, isPlaying: !!pb.isPlaying, positionMs: pb.positionMs ?? 0, updatedAtServer: (pb.updatedAtServer ?? new Date()).toISOString?.() ?? pb.updatedAtServer, revision: pb.revision ?? 0 },
      queue: room.queue.map((q: any, index: number) => ({ index, song: byId.get(String(q.songId)) ?? null, addedBy: String(q.addedBy) })),
      participants: parts.filter((p: any) => p.userId).map((p: any) => ({ userId: String(p.userId._id), displayName: p.userId.displayName, avatarUrl: p.userId.avatarUrl ?? null, role: p.role, online: p.online })),
      serverTime: Date.now(),
    };
  },

  async join(userId: string, code: string) {
    const room = await loadOpen(code, userId);
    const u = await User.findById(userId).select('status').lean();
    if (!u || u.status !== 'active') throw forbidden('Account is not available');
    const existing = await RoomParticipant.findOne({ roomId: room._id, userId });
    if (!existing?.online) {
      const online = await RoomParticipant.countDocuments({ roomId: room._id, online: true });
      if (online >= room.maxParticipants) throw new AppError(409, 'ROOM_FULL', 'This room is full');
    }
    await RoomParticipant.updateOne(
      { roomId: room._id, userId },
      { $set: { online: true }, $unset: { leftAt: 1 }, $setOnInsert: { role: String(room.hostId) === userId ? 'host' : 'participant', joinedAt: new Date() } },
      { upsert: true },
    );
    if (!existing) await recordActivity(userId, 'joined_room', 'room', room._id);
    return roomService.snapshot(room.code);
  },

  /** Presence only (socket dropped). The participant keeps their seat and can resume with room:join. */
  async markOffline(userId: string, code: string) {
    const room = await ListeningRoom.findOne({ code: code.toUpperCase() }).select('_id').lean();
    if (room) await RoomParticipant.updateOne({ roomId: room._id, userId }, { $set: { online: false, leftAt: new Date() } });
  },

  /** Explicit leave. Host leaving hands the room to the longest-present online participant, or closes it if alone. */
  async leave(userId: string, code: string): Promise<{ closed: boolean; newHostId?: string }> {
    const room = await loadOpen(code);
    await RoomParticipant.updateOne({ roomId: room._id, userId }, { $set: { online: false, leftAt: new Date() } });
    if (String(room.hostId) !== userId) return { closed: false };
    const next = await RoomParticipant.findOne({ roomId: room._id, online: true, userId: { $ne: userId } }).sort({ joinedAt: 1 });
    if (!next) {
      await ListeningRoom.updateOne({ _id: room._id }, { $set: { status: 'closed', closedAt: new Date(), 'playback.isPlaying': false } });
      return { closed: true };
    }
    await Promise.all([ListeningRoom.updateOne({ _id: room._id }, { $set: { hostId: next.userId } }), RoomParticipant.updateOne({ _id: next._id }, { $set: { role: 'host' } }), RoomParticipant.updateOne({ roomId: room._id, userId }, { $set: { role: 'participant' } })]);
    return { closed: false, newHostId: String(next.userId) };
  },

  async close(userId: string, code: string) {
    const room = await loadOpen(code);
    if (String(room.hostId) !== userId) throw forbidden('Only the host can close the room');
    await ListeningRoom.updateOne({ _id: room._id }, { $set: { status: 'closed', closedAt: new Date(), 'playback.isPlaying': false } });
    await RoomParticipant.updateMany({ roomId: room._id }, { $set: { online: false, leftAt: new Date() } });
  },

  /** Host-only transport controls. The server stamps time itself; clients never choose `updatedAtServer`. */
  async control(userId: string, code: string, cmd: Control) {
    const room = await loadOpen(code);
    await requireMember(room._id, userId);
    if (String(room.hostId) !== userId) throw forbidden('Only the host can control playback');
    const now = new Date();
    const pb = room.playback!;
    const cur = pb.songId ? await Song.findOne({ _id: pb.songId, status: 'approved' }).select('durationSec').lean() : null;
    const clamp = (ms: number | undefined, fallback: number) => {
      const v = ms === undefined || !Number.isFinite(ms) ? fallback : ms;
      return Math.max(0, cur ? Math.min(v, cur.durationSec * 1000) : v);
    };
    const here = currentPositionMs({ isPlaying: !!pb.isPlaying, positionMs: pb.positionMs ?? 0, updatedAtServer: pb.updatedAtServer ?? now }, now.getTime());

    let set: Record<string, unknown>;
    let pop = false;
    switch (cmd.action) {
      case 'play':
        if (!pb.songId) {
          const first = room.queue[0];
          if (!first) throw badRequest('Nothing to play: add a song to the queue first');
          set = { 'playback.songId': first.songId, 'playback.positionMs': 0, 'playback.isPlaying': true };
          pop = true;
        } else set = { 'playback.isPlaying': true, 'playback.positionMs': clamp(cmd.positionMs, here) };
        break;
      case 'pause':
        set = { 'playback.isPlaying': false, 'playback.positionMs': clamp(cmd.positionMs, here) };
        break;
      case 'seek':
        if (!pb.songId) throw badRequest('Nothing is playing');
        set = { 'playback.positionMs': clamp(cmd.positionMs, 0) };
        break;
      case 'track': {
        if (!(await Song.exists({ _id: cmd.songId, status: 'approved' }))) throw notFound('Song');
        set = { 'playback.songId': new Types.ObjectId(cmd.songId), 'playback.positionMs': 0, 'playback.isPlaying': true };
        break;
      }
      case 'next': {
        const nxt = room.queue[0];
        set = nxt ? { 'playback.songId': nxt.songId, 'playback.positionMs': 0, 'playback.isPlaying': true } : { 'playback.songId': null, 'playback.positionMs': 0, 'playback.isPlaying': false };
        pop = !!nxt;
        break;
      }
    }
    await ListeningRoom.updateOne(
      { _id: room._id },
      { $set: { ...set, 'playback.updatedAtServer': now }, $inc: { 'playback.revision': 1 }, ...(pop ? { $pop: { queue: -1 as const } } : {}) },
    );
    return roomService.snapshot(code);
  },

  async queueAdd(userId: string, code: string, songId: string) {
    const room = await loadOpen(code);
    await requireMember(room._id, userId);
    if (!(await Song.exists({ _id: songId, status: 'approved' }))) throw notFound('Song');
    if (room.queue.length >= MAX_QUEUE) throw new AppError(409, 'QUEUE_FULL', 'The queue is full');
    await ListeningRoom.updateOne({ _id: room._id, $expr: { $lt: [{ $size: '$queue' }, MAX_QUEUE] } }, { $push: { queue: { songId, addedBy: userId } }, $inc: { 'playback.revision': 1 } });
    return roomService.snapshot(code);
  },

  async queueRemove(userId: string, code: string, index: number) {
    const room = await loadOpen(code);
    await requireMember(room._id, userId);
    const item = room.queue[index];
    if (!item) throw notFound('Queue item');
    if (String(room.hostId) !== userId && String(item.addedBy) !== userId) throw forbidden('Only the host or the person who added it can remove this');
    // remove by (songId, addedBy) at that position atomically: guard against concurrent index shifts
    const queue = room.queue.filter((_, i) => i !== index);
    const res = await ListeningRoom.updateOne({ _id: room._id, 'playback.revision': room.playback!.revision }, { $set: { queue }, $inc: { 'playback.revision': 1 } });
    if (!res.matchedCount) throw new AppError(409, 'STALE_QUEUE', 'The queue changed; refresh and try again');
    return roomService.snapshot(code);
  },

  async invite(hostId: string, code: string, targetUserId: string) {
    const room = await loadOpen(code);
    if (String(room.hostId) !== hostId) throw forbidden('Only the host can invite people');
    const [target, host] = await Promise.all([User.findOne({ _id: targetUserId, status: 'active' }).select('_id').lean(), User.findById(hostId).select('displayName').lean()]);
    if (!target) throw notFound('User');
    await notify({ userId: targetUserId, type: 'collaboration', title: 'Listening room invite', body: `${host?.displayName ?? 'Someone'} invited you to "${room.name}"`, data: { roomCode: room.code }, idempotencyKey: `roominvite:${room.code}:${targetUserId}` });
    return { invited: true };
  },

  async myRooms(userId: string) {
    const parts = await RoomParticipant.find({ userId, online: true }).select('roomId').lean();
    const rooms = await ListeningRoom.find({ _id: { $in: parts.map((p) => p.roomId) }, status: 'open' }).select('code name hostId').lean();
    return rooms.map((r) => ({ code: r.code, name: r.name, isHost: String(r.hostId) === userId }));
  },
};
