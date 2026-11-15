import { Types } from 'mongoose';
import type { z } from 'zod';
import { Follow, Playlist, Song, User } from '../models/index.js';
import { env } from '../config/env.js';
import { AppError, badRequest, conflict, forbidden, notFound } from '../utils/errors.js';
import { keysetFilter, keysetResult } from '../utils/keyset.js';
import { recordActivity } from './activity.service.js';
import { songPopulate, toSong } from './catalog.service.js';
import { notify } from './notification.service.js';
import { emitToRoom } from '../socket/emitter.js';
import type * as v from '../validators/library.validators.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
const MAX_ITEMS = 1000;
type Action = 'add' | 'remove' | 'reorder' | 'rename' | 'create';
type Role = 'owner' | 'editor' | 'viewer' | 'public' | 'none';

function roleOf(pl: any, userId: string): Role {
  if (String(pl.ownerId?._id ?? pl.ownerId) === userId) return 'owner';
  const c = (pl.collaborators ?? []).find((x: any) => String(x.userId) === userId);
  if (c) return c.permission === 'edit' && pl.collaborative ? 'editor' : 'viewer';
  return pl.visibility === 'public' ? 'public' : 'none';
}

const toBrief = (p: any, userId: string) => ({
  id: String(p._id),
  name: p.name,
  description: p.description ?? null,
  coverUrl: p.coverUrl ?? null,
  ownerId: String(p.ownerId?._id ?? p.ownerId),
  owner: p.ownerId?._id ? { id: String(p.ownerId._id), displayName: p.ownerId.displayName, username: p.ownerId.username ?? null } : undefined,
  visibility: p.visibility,
  collaborative: p.collaborative,
  trackCount: p.items?.length ?? 0,
  followerCount: p.followerCount,
  version: p.version,
  role: roleOf(p, userId),
  updatedAt: p.updatedAt,
});

export const playlistService = {
  async create(userId: string, input: z.infer<typeof v.createPlaylistBody>) {
    const pl = await Playlist.create({ ...input, ownerId: userId, history: [{ version: 1, action: 'create', by: userId }] });
    if (pl.visibility === 'public') await recordActivity(userId, 'created_playlist', 'playlist', pl._id);
    return toBrief(pl.toObject(), userId);
  },

  async list(userId: string, q: { limit: number; cursor?: string; scope: 'mine' | 'followed' | 'featured' }) {
    let filter: Record<string, unknown>;
    if (q.scope === 'mine') filter = { $or: [{ ownerId: userId }, { 'collaborators.userId': userId }] };
    else if (q.scope === 'featured') filter = { featured: true, visibility: 'public' };
    else {
      const ids = (await Follow.find({ followerId: userId, targetType: 'playlist' }).select('targetId').lean()).map((f) => f.targetId);
      filter = { _id: { $in: ids }, $or: [{ visibility: 'public' }, { ownerId: userId }, { 'collaborators.userId': userId }] };
    }
    const rows = await Playlist.find({ $and: [filter, keysetFilter('updatedAt', q.cursor, 'date')] })
      .sort({ updatedAt: -1, _id: -1 }).limit(q.limit + 1).select('-history').populate('ownerId', 'displayName username').lean();
    const page = keysetResult(rows as any[], q.limit, 'updatedAt');
    return { items: page.items.map((p) => toBrief(p, userId)), meta: page.meta };
  },

  async load(id: string, userId: string, need: 'read' | 'edit' | 'owner') {
    const pl: any = await Playlist.findById(id).lean();
    if (!pl) throw notFound('Playlist');
    const role = roleOf(pl, userId);
    if (role === 'none') throw notFound('Playlist'); // private playlists are invisible, not "forbidden"
    if (need === 'owner' && role !== 'owner') throw forbidden('Only the owner can do this');
    if (need === 'edit' && role !== 'owner' && role !== 'editor') throw forbidden('You do not have edit access to this playlist');
    return { pl, role };
  },

  async get(id: string, userId: string) {
    const { pl } = await playlistService.load(id, userId, 'read');
    const owner = await User.findById(pl.ownerId).select('displayName username').lean();
    const songIds = pl.items.map((i: any) => i.songId);
    const songs: any[] = await Song.find({ _id: { $in: songIds }, status: 'approved' }).populate(songPopulate).lean();
    const byId = new Map(songs.map((s) => [String(s._id), s]));
    const tracks = pl.items
      .map((i: any) => ({ s: byId.get(String(i.songId)), i }))
      .filter((x: any) => x.s) // removed/unapproved songs are skipped, not shown as broken rows
      .map((x: any) => ({ ...toSong(x.s), addedAt: x.i.addedAt, addedBy: String(x.i.addedBy) }));
    const following = await Follow.exists({ followerId: userId, targetType: 'playlist', targetId: id });
    return {
      ...toBrief({ ...pl, ownerId: owner ?? pl.ownerId }, userId),
      isFollowing: !!following,
      collaborators: pl.collaborators.map((c: any) => ({ userId: String(c.userId), permission: c.permission })),
      tracks,
    };
  },

  async update(id: string, userId: string, patch: z.infer<typeof v.updatePlaylistBody>) {
    const { expectedVersion, ...fields } = patch;
    return playlistService.mutate(id, userId, 'owner', 'rename', expectedVersion, (pl) => ({ set: fields, items: pl.items }));
  },

  async remove(id: string, userId: string) {
    await playlistService.load(id, userId, 'owner');
    await Promise.all([Playlist.deleteOne({ _id: id }), Follow.deleteMany({ targetType: 'playlist', targetId: id })]);
  },

  async addSongs(id: string, userId: string, songIds: string[], expectedVersion?: number) {
    const unique = [...new Set(songIds)];
    const found = await Song.find({ _id: { $in: unique }, status: 'approved' }).select('_id').lean();
    if (found.length !== unique.length) throw badRequest('One or more songs do not exist or are unavailable');
    let skipped: string[] = [];
    const out = await playlistService.mutate(id, userId, 'edit', 'add', expectedVersion, (pl) => {
      const present = new Set(pl.items.map((i: any) => String(i.songId)));
      const fresh = unique.filter((s) => !present.has(s));
      skipped = unique.filter((s) => present.has(s));
      if (pl.items.length + fresh.length > MAX_ITEMS) throw badRequest(`A playlist can hold at most ${MAX_ITEMS} songs`);
      return { items: [...pl.items, ...fresh.map((s) => ({ songId: new Types.ObjectId(s), addedBy: new Types.ObjectId(userId), addedAt: new Date() }))] };
    });
    return { ...out, skippedDuplicates: skipped };
  },

  async removeSong(id: string, userId: string, songId: string, expectedVersion?: number) {
    return playlistService.mutate(id, userId, 'edit', 'remove', expectedVersion, (pl) => {
      const items = pl.items.filter((i: any) => String(i.songId) !== songId);
      if (items.length === pl.items.length) throw notFound('Song in playlist');
      return { items };
    });
  },

  async reorder(id: string, userId: string, songIds: string[], expectedVersion?: number) {
    return playlistService.mutate(id, userId, 'edit', 'reorder', expectedVersion, (pl) => {
      const current = new Map(pl.items.map((i: any) => [String(i.songId), i]));
      if (songIds.length !== current.size || new Set(songIds).size !== songIds.length || !songIds.every((s) => current.has(s))) {
        throw badRequest('songIds must be a permutation of the playlist\'s current songs');
      }
      return { items: songIds.map((s) => current.get(s)) };
    });
  },

  /**
   * Optimistic concurrency: update is conditional on `version`. With expectedVersion a stale client gets 409 + current
   * version so it can refetch/merge; without one we recompute against fresh state (bounded retries).
   */
  async mutate(
    id: string, userId: string, need: 'edit' | 'owner', action: Action, expectedVersion: number | undefined,
    fn: (pl: any) => { items?: any[]; set?: Record<string, unknown> },
  ) {
    for (let attempt = 0; attempt < 12; attempt++) {
      if (attempt > 0) await new Promise((r) => setTimeout(r, Math.random() * 15 * attempt)); // jittered backoff under contention
      const { pl } = await playlistService.load(id, userId, need);
      if (expectedVersion !== undefined && pl.version !== expectedVersion) {
        throw new AppError(409, 'VERSION_CONFLICT', 'Playlist was modified by someone else', { currentVersion: pl.version });
      }
      const change = fn(pl);
      const $set: Record<string, unknown> = { ...(change.set ?? {}) };
      if (change.items) $set.items = change.items;
      const res = await Playlist.findOneAndUpdate(
        { _id: id, version: pl.version },
        { $set, $inc: { version: 1 }, $push: { history: { $each: [{ version: pl.version + 1, action, by: userId, at: new Date() }], $slice: -100 } } },
        { returnDocument: 'after', runValidators: true },
      ).select('-history').lean();
      if (res) {
        emitToRoom(`playlist:${id}`, 'playlist:updated', { playlistId: id, version: res.version, action, by: userId });
        return { id, version: res.version, trackCount: res.items.length };
      }
      if (expectedVersion !== undefined) {
        const cur = await Playlist.findById(id).select('version').lean();
        throw new AppError(409, 'VERSION_CONFLICT', 'Playlist was modified by someone else', { currentVersion: cur?.version });
      }
    }
    throw conflict('Playlist is being modified heavily; please retry');
  },

  async history(id: string, userId: string) {
    await playlistService.load(id, userId, 'read');
    const pl: any = await Playlist.findById(id).select('history').populate('history.by', 'displayName').lean();
    return [...(pl?.history ?? [])].reverse().map((h: any) => ({ version: h.version, action: h.action, at: h.at, by: h.by ? { id: String(h.by._id), displayName: h.by.displayName } : null }));
  },

  async duplicate(id: string, userId: string) {
    const { pl } = await playlistService.load(id, userId, 'read');
    const live = new Set((await Song.find({ _id: { $in: pl.items.map((i: any) => i.songId) }, status: 'approved' }).select('_id').lean()).map((s) => String(s._id)));
    const copy = await Playlist.create({
      name: `${pl.name} (copy)`.slice(0, 100), description: pl.description, coverUrl: pl.coverUrl, ownerId: userId, visibility: 'private',
      items: pl.items.filter((i: any) => live.has(String(i.songId))).map((i: any) => ({ songId: i.songId, addedBy: userId, addedAt: new Date() })),
      history: [{ version: 1, action: 'create', by: userId }],
    });
    return toBrief(copy.toObject(), userId);
  },

  async follow(id: string, userId: string, on: boolean) {
    const { pl, role } = await playlistService.load(id, userId, 'read');
    if (role === 'owner') throw badRequest('You own this playlist');
    if (on) {
      try {
        await Follow.create({ followerId: userId, targetType: 'playlist', targetId: pl._id });
      } catch (e: any) {
        if (e?.code === 11000) return { following: true, changed: false };
        throw e;
      }
      await Playlist.updateOne({ _id: id }, { $inc: { followerCount: 1 } });
      return { following: true, changed: true };
    }
    const del = await Follow.deleteOne({ followerId: userId, targetType: 'playlist', targetId: id });
    if (del.deletedCount) await Playlist.updateOne({ _id: id, followerCount: { $gt: 0 } }, { $inc: { followerCount: -1 } });
    return { following: false, changed: del.deletedCount > 0 };
  },

  async addCollaborator(id: string, ownerId: string, input: { userId: string; permission: 'view' | 'edit' }) {
    await playlistService.load(id, ownerId, 'owner');
    if (input.userId === ownerId) throw badRequest('You already own this playlist');
    if (!(await User.exists({ _id: input.userId, status: 'active' }))) throw notFound('User');
    // Upsert permission: pull then push keeps one entry per user.
    await Playlist.updateOne({ _id: id }, { $pull: { collaborators: { userId: input.userId } } });
    await Playlist.updateOne({ _id: id }, { $push: { collaborators: input }, $set: { collaborative: true }, $inc: { version: 1 } });
    const [pl, owner] = await Promise.all([Playlist.findById(id).select('name').lean(), User.findById(ownerId).select('displayName').lean()]);
    await notify({ userId: input.userId, type: 'collaboration', title: 'Playlist invitation', body: `${owner?.displayName ?? 'Someone'} added you to "${pl?.name}" (${input.permission})`, data: { playlistId: id }, idempotencyKey: `collab:${id}:${input.userId}:${input.permission}` });
    emitToRoom(`playlist:${id}`, 'playlist:updated', { playlistId: id, action: 'collaborators', by: ownerId });
    return { userId: input.userId, permission: input.permission };
  },

  async removeCollaborator(id: string, actorId: string, targetUserId: string) {
    const { role } = await playlistService.load(id, actorId, 'read');
    if (role !== 'owner' && actorId !== targetUserId) throw forbidden('Only the owner can remove other collaborators');
    const res = await Playlist.updateOne({ _id: id }, { $pull: { collaborators: { userId: targetUserId } } });
    if (!res.modifiedCount) throw notFound('Collaborator');
  },

  shareLink(pl: { _id: unknown; visibility: string }) {
    if (pl.visibility !== 'public') throw badRequest('Make the playlist public before sharing');
    return { url: `${env.APP_WEB_URL}/playlist/${pl._id}` };
  },

  async share(id: string, userId: string) {
    const { pl } = await playlistService.load(id, userId, 'read');
    return playlistService.shareLink(pl);
  },
};
