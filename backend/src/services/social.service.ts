import { ActivityEvent, Album, Artist, Follow, Playlist, Song, User } from '../models/index.js';
import { badRequest, notFound } from '../utils/errors.js';
import { decodeCursor } from '../utils/pagination.js';
import { recordActivity } from './activity.service.js';
import { notify } from './notification.service.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
const publicUser = (u: any) => ({ id: String(u._id), displayName: u.displayName, username: u.username ?? null, avatarUrl: u.avatarUrl ?? null });

async function hydrate(events: any[]) {
  const ids = (t: string) => [...new Set(events.filter((e) => e.targetType === t && e.targetId).map((e) => String(e.targetId)))];
  const [songs, albums, artists, playlists, users, actors] = await Promise.all([
    Song.find({ _id: { $in: ids('song') }, status: 'approved' }).select('title artistId').populate('artistId', 'name').lean(),
    Album.find({ _id: { $in: ids('album') }, status: 'approved' }).select('title').lean(),
    Artist.find({ _id: { $in: ids('artist') } }).select('name').lean(),
    Playlist.find({ _id: { $in: ids('playlist') }, visibility: 'public' }).select('name').lean(),
    User.find({ _id: { $in: ids('user') } }).select('displayName username avatarUrl').lean(),
    User.find({ _id: { $in: [...new Set(events.map((e) => String(e.userId)))] } }).select('displayName username avatarUrl').lean(),
  ]);
  const m = {
    song: new Map(songs.map((s: any) => [String(s._id), { title: s.title, subtitle: s.artistId?.name ?? null }])),
    album: new Map(albums.map((a: any) => [String(a._id), { title: a.title, subtitle: null }])),
    artist: new Map(artists.map((a: any) => [String(a._id), { title: a.name, subtitle: null }])),
    playlist: new Map(playlists.map((p: any) => [String(p._id), { title: p.name, subtitle: null }])),
    user: new Map(users.map((u: any) => [String(u._id), { title: u.displayName, subtitle: u.username ? `@${u.username}` : null }])),
  } as Record<string, Map<string, { title: string; subtitle: string | null }>>;
  const actorMap = new Map(actors.map((u: any) => [String(u._id), publicUser(u)]));
  // events whose target no longer exists / is no longer public are dropped rather than rendered broken
  return events
    .map((e) => {
      const t = e.targetType ? m[e.targetType]?.get(String(e.targetId)) : undefined;
      return t ? { id: String(e._id), type: e.type, at: e.createdAt, user: actorMap.get(String(e.userId)), target: { type: e.targetType, id: String(e.targetId), ...t } } : null;
    })
    .filter(Boolean);
}

async function page(filter: Record<string, unknown>, limit: number, cursor?: string) {
  const before = decodeCursor(cursor);
  const rows = await ActivityEvent.find({ ...filter, ...(before ? { _id: { $lt: before } } : {}) }).sort({ _id: -1 }).limit(limit + 1).lean();
  const hasMore = rows.length > limit;
  const slice = hasMore ? rows.slice(0, limit) : rows;
  return { items: await hydrate(slice), meta: { nextCursor: hasMore ? String(slice.at(-1)!._id) : null, limit } };
}

export const socialService = {
  async follow(me: string, targetId: string) {
    if (me === targetId) throw badRequest('You cannot follow yourself');
    const [target, self] = await Promise.all([User.findOne({ _id: targetId, status: 'active' }).select('_id').lean(), User.findById(me).select('displayName').lean()]);
    if (!target) throw notFound('User');
    try {
      await Follow.create({ followerId: me, targetType: 'user', targetId });
    } catch (e: any) {
      if (e?.code === 11000) return { following: true, changed: false };
      throw e;
    }
    await Promise.all([User.updateOne({ _id: targetId }, { $inc: { followerCount: 1 } }), User.updateOne({ _id: me }, { $inc: { followingCount: 1 } })]);
    await recordActivity(me, 'followed', 'user', targetId);
    await notify({ userId: targetId, type: 'follower', title: 'New follower', body: `${self?.displayName ?? 'Someone'} started following you`, data: { userId: me }, idempotencyKey: `follower:${me}:${targetId}` });
    return { following: true, changed: true };
  },

  async unfollow(me: string, targetId: string) {
    const del = await Follow.deleteOne({ followerId: me, targetType: 'user', targetId });
    if (del.deletedCount) {
      await Promise.all([User.updateOne({ _id: targetId, followerCount: { $gt: 0 } }, { $inc: { followerCount: -1 } }), User.updateOne({ _id: me, followingCount: { $gt: 0 } }, { $inc: { followingCount: -1 } })]);
    }
    return { following: false, changed: del.deletedCount > 0 };
  },

  async profile(viewerId: string, id: string) {
    const u: any = await User.findOne({ _id: id, status: 'active' }).lean();
    if (!u) throw notFound('User');
    const isSelf = viewerId === id;
    const isFollowing = !isSelf && !!(await Follow.exists({ followerId: viewerId, targetType: 'user', targetId: id }));
    const locked = u.privacy?.privateProfile && !isSelf && !isFollowing;
    return {
      ...publicUser(u),
      isSelf, isFollowing, locked,
      ...(locked ? {} : { bio: u.bio ?? null, followerCount: u.followerCount, followingCount: u.followingCount }),
    };
  },

  async playlists(viewerId: string, id: string) {
    const p = await socialService.profile(viewerId, id);
    if (p.locked) return [];
    const rows = await Playlist.find({ ownerId: id, visibility: 'public' }).sort({ updatedAt: -1 }).limit(50).select('name description coverUrl items followerCount').lean();
    return rows.map((r: any) => ({ id: String(r._id), name: r.name, description: r.description ?? null, coverUrl: r.coverUrl ?? null, trackCount: r.items.length, followerCount: r.followerCount }));
  },

  async activity(viewerId: string, id: string, q: { limit: number; cursor?: string }) {
    const u: any = await User.findOne({ _id: id, status: 'active' }).select('privacy').lean();
    if (!u) throw notFound('User');
    if (viewerId === id) return page({ userId: id }, q.limit, q.cursor);
    const follows = !!(await Follow.exists({ followerId: viewerId, targetType: 'user', targetId: id }));
    if (u.privacy?.privateProfile && !follows) return { items: [], meta: { nextCursor: null, limit: q.limit } };
    return page({ userId: id, visibility: 'public', ...(u.privacy?.hideListeningActivity ? { type: { $nin: ['played', 'liked'] } } : {}) }, q.limit, q.cursor);
  },

  /** Friend activity: public events from people I follow, honouring each person's current privacy flags. */
  async feed(viewerId: string, q: { limit: number; cursor?: string }) {
    const ids = (await Follow.find({ followerId: viewerId, targetType: 'user' }).select('targetId').limit(1000).lean()).map((f) => f.targetId);
    if (!ids.length) return { items: [], meta: { nextCursor: null, limit: q.limit } };
    const hiders = (await User.find({ _id: { $in: ids }, 'privacy.hideListeningActivity': true }).select('_id').lean()).map((u) => u._id);
    return page({ visibility: 'public', $or: [{ userId: { $in: ids, $nin: hiders } }, { userId: { $in: hiders }, type: { $nin: ['played', 'liked'] } }] }, q.limit, q.cursor);
  },
};
