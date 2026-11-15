import { Types } from 'mongoose';
import { Artist, AuditLog, Job, ListeningHistory, Report, Song, Subscription, User } from '../models/index.js';
import { sessionRepository } from '../repositories/session.repository.js';
import { AppError, badRequest, forbidden, notFound } from '../utils/errors.js';
import { decodeCursor } from '../utils/pagination.js';
import { identity } from './identity.service.js';
import { logger } from '../utils/logger.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
const DAY = 86_400_000;
const dayKey = { $dateToString: { format: '%Y-%m-%d', date: '$playedAt' } };

export const adminService = {
  async analytics(days = 30) {
    const since = new Date(Date.now() - days * DAY);
    const day1 = new Date(Date.now() - DAY);
    const counted = { counted: true, playedAt: { $gte: since } };
    const [users, songsByStatus, subsByPlan, pendingReports, failedJobs, playsPerDay, topSongs, topArtists, signupsPerDay, dau] = await Promise.all([
      User.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
      Song.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
      User.aggregate([{ $match: { status: 'active' } }, { $group: { _id: '$plan', n: { $sum: 1 } } }]),
      Report.countDocuments({ status: 'open' }),
      Job.countDocuments({ status: 'failed' }),
      ListeningHistory.aggregate([{ $match: counted }, { $group: { _id: dayKey, plays: { $sum: 1 }, listeners: { $addToSet: '$userId' } } }, { $project: { plays: 1, listeners: { $size: '$listeners' } } }, { $sort: { _id: 1 } }]),
      ListeningHistory.aggregate([{ $match: counted }, { $group: { _id: '$songId', plays: { $sum: 1 } } }, { $sort: { plays: -1 } }, { $limit: 10 }, { $lookup: { from: 'songs', localField: '_id', foreignField: '_id', as: 's' } }, { $unwind: '$s' }, { $project: { plays: 1, title: '$s.title' } }]),
      ListeningHistory.aggregate([{ $match: counted }, { $group: { _id: '$artistId', plays: { $sum: 1 } } }, { $sort: { plays: -1 } }, { $limit: 10 }, { $lookup: { from: 'artists', localField: '_id', foreignField: '_id', as: 'a' } }, { $unwind: '$a' }, { $project: { plays: 1, name: '$a.name' } }]),
      User.aggregate([{ $match: { createdAt: { $gte: since } } }, { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, n: { $sum: 1 } } }, { $sort: { _id: 1 } }]),
      ListeningHistory.distinct('userId', { playedAt: { $gte: day1 } }),
    ]);
    const map = (rows: any[]) => Object.fromEntries(rows.map((r) => [r._id, r.n]));
    return {
      windowDays: days,
      totals: { usersByStatus: map(users), songsByStatus: map(songsByStatus), activeUsersByPlan: map(subsByPlan) },
      activeListeners24h: dau.length,
      moderation: { openReports: pendingReports, pendingSongs: map(songsByStatus).pending ?? 0 },
      system: { failedJobs },
      playsPerDay: playsPerDay.map((r) => ({ date: r._id, plays: r.plays, listeners: r.listeners })),
      signupsPerDay: signupsPerDay.map((r) => ({ date: r._id, signups: r.n })),
      topSongs: topSongs.map((r) => ({ id: String(r._id), title: r.title, plays: r.plays })),
      topArtists: topArtists.map((r) => ({ id: String(r._id), name: r.name, plays: r.plays })),
    };
  },

  async listUsers(q: { q?: string; role?: string; status?: string; limit: number; cursor?: string }) {
    const before = decodeCursor(q.cursor);
    const filter: Record<string, unknown> = { ...(q.role ? { role: q.role } : {}), ...(q.status ? { status: q.status } : {}), ...(before ? { _id: { $lt: before } } : {}) };
    if (q.q) {
      const rx = new RegExp(q.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ email: rx }, { displayName: rx }, { username: rx }];
    }
    const rows: any[] = await User.find(filter).sort({ _id: -1 }).limit(q.limit + 1).select('email displayName username role status plan emailVerified createdAt lastLoginAt').lean();
    const hasMore = rows.length > q.limit;
    const items = (hasMore ? rows.slice(0, q.limit) : rows).map((u) => ({ id: String(u._id), email: u.email, displayName: u.displayName, username: u.username ?? null, role: u.role, status: u.status, plan: u.plan, emailVerified: u.emailVerified, createdAt: u.createdAt, lastLoginAt: u.lastLoginAt ?? null }));
    return { items, meta: { nextCursor: hasMore ? items.at(-1)!.id : null, limit: q.limit } };
  },

  async updateUser(actorId: string, id: string, patch: { status?: 'active' | 'suspended'; role?: 'user' | 'artist' | 'admin' }) {
    if (actorId === id) throw forbidden('Admins cannot change their own role or status');
    const user = await User.findById(id);
    if (!user || user.status === 'deleted') throw notFound('User');
    const before = { role: user.role, status: user.status };
    if (patch.role === 'artist' && !user.artistId) throw badRequest('Link an artist profile first (POST /admin/artists with ownerUserId)');
    if (patch.role) user.role = patch.role;
    if (patch.status) user.status = patch.status;
    await user.save();
    if (patch.status === 'suspended' || (patch.role && patch.role !== before.role)) {
      await sessionRepository.revokeAllForUser(id); // role/suspension must take effect now, not at next token expiry
      await identity().revokeUserSessions(user.firebaseUid).catch((err) => logger.warn({ err }, 'IdP session revoke failed'));
    }
    return { before, after: { role: user.role, status: user.status }, user: { id, email: user.email, displayName: user.displayName, role: user.role, status: user.status } };
  },

  async createReport(reporterId: string, r: { targetType: 'song' | 'playlist' | 'user' | 'comment'; targetId: string; reason: 'spam' | 'inappropriate' | 'copyright' | 'harassment' | 'other'; details?: string }) {
    try {
      const doc = await Report.create({ ...r, reporterId });
      return { id: String(doc._id), status: doc.status };
    } catch (e) {
      if ((e as { code?: number }).code === 11000) throw new AppError(409, 'ALREADY_REPORTED', 'You have already reported this');
      throw e;
    }
  },

  async listReports(q: { status?: string; limit: number; cursor?: string }) {
    const before = decodeCursor(q.cursor);
    const filter: Record<string, unknown> = { ...(q.status ? { status: q.status } : {}), ...(before ? { _id: { $lt: before } } : {}) };
    const rows: any[] = await Report.find(filter).sort({ _id: -1 }).limit(q.limit + 1).populate('reporterId', 'displayName').lean();
    const hasMore = rows.length > q.limit;
    const items = (hasMore ? rows.slice(0, q.limit) : rows).map((r) => ({ id: String(r._id), targetType: r.targetType, targetId: String(r.targetId), reason: r.reason, details: r.details ?? null, status: r.status, reporter: r.reporterId ? { id: String(r.reporterId._id), displayName: r.reporterId.displayName } : null, createdAt: r.createdAt, resolution: r.resolution ?? null }));
    return { items, meta: { nextCursor: hasMore ? items.at(-1)!.id : null, limit: q.limit } };
  },

  /** Resolving can take a moderation action on the target (currently: remove a reported song). */
  async resolveReport(adminId: string, id: string, b: { status: 'resolved' | 'dismissed'; resolution?: string; removeContent?: boolean }) {
    const report = await Report.findById(id);
    if (!report) throw notFound('Report');
    if (report.status !== 'open') throw new AppError(409, 'ALREADY_RESOLVED', 'Report was already handled');
    if (b.removeContent && b.status === 'resolved') {
      if (report.targetType !== 'song') throw badRequest('Automatic removal is only supported for songs');
      await Song.updateOne({ _id: report.targetId }, { $set: { status: 'removed' } });
    }
    Object.assign(report, { status: b.status, resolution: b.resolution, resolvedBy: adminId, resolvedAt: new Date() });
    await report.save();
    return { id, status: report.status };
  },

  async auditLogs(q: { action?: string; actorId?: string; limit: number; cursor?: string }) {
    const before = decodeCursor(q.cursor);
    const filter: Record<string, unknown> = { ...(q.action ? { action: q.action } : {}), ...(q.actorId ? { actorId: q.actorId } : {}), ...(before ? { _id: { $lt: before } } : {}) };
    const rows: any[] = await AuditLog.find(filter).sort({ _id: -1 }).limit(q.limit + 1).populate('actorId', 'displayName email').lean();
    const hasMore = rows.length > q.limit;
    const items = (hasMore ? rows.slice(0, q.limit) : rows).map((r) => ({ id: String(r._id), action: r.action, actor: r.actorId ? { id: String(r.actorId._id), displayName: r.actorId.displayName } : null, targetType: r.targetType ?? null, targetId: r.targetId ? String(r.targetId) : null, before: r.before ?? null, after: r.after ?? null, ip: r.ip ?? null, requestId: r.requestId ?? null, at: r.createdAt }));
    return { items, meta: { nextCursor: hasMore ? items.at(-1)!.id : null, limit: q.limit } };
  },

  async listSubscriptions(q: { limit: number; cursor?: string }) {
    const before = decodeCursor(q.cursor);
    const rows: any[] = await Subscription.find(before ? { _id: { $lt: before } } : {}).sort({ _id: -1 }).limit(q.limit + 1).populate('userId', 'email displayName').lean();
    const hasMore = rows.length > q.limit;
    const items = (hasMore ? rows.slice(0, q.limit) : rows).map((s) => ({ id: String(s._id), user: s.userId ? { id: String(s.userId._id), email: s.userId.email } : null, plan: s.plan, status: s.status, provider: s.provider, currentPeriodEnd: s.currentPeriodEnd ?? null }));
    return { items, meta: { nextCursor: hasMore ? items.at(-1)!.id : null, limit: q.limit } };
  },

  /** Artist dashboard: plays, unique listeners, top songs over the window. Scoped to the caller's own artist. */
  async artistAnalytics(userId: string, days = 30) {
    const u = await User.findById(userId).select('artistId').lean();
    if (!u?.artistId) throw forbidden('Your account has no artist profile');
    const artistId = new Types.ObjectId(String(u.artistId));
    const since = new Date(Date.now() - days * DAY);
    const match = { artistId, counted: true, playedAt: { $gte: since } };
    const [artist, perDay, top, listeners] = await Promise.all([
      Artist.findById(artistId).select('name followerCount monthlyListeners').lean(),
      ListeningHistory.aggregate([{ $match: match }, { $group: { _id: dayKey, plays: { $sum: 1 } } }, { $sort: { _id: 1 } }]),
      ListeningHistory.aggregate([{ $match: match }, { $group: { _id: '$songId', plays: { $sum: 1 }, listeners: { $addToSet: '$userId' } } }, { $project: { plays: 1, listeners: { $size: '$listeners' } } }, { $sort: { plays: -1 } }, { $limit: 10 }, { $lookup: { from: 'songs', localField: '_id', foreignField: '_id', as: 's' } }, { $unwind: '$s' }, { $project: { plays: 1, listeners: 1, title: '$s.title' } }]),
      ListeningHistory.distinct('userId', match),
    ]);
    return {
      windowDays: days,
      artist: { id: String(artistId), name: artist?.name, followerCount: artist?.followerCount ?? 0, monthlyListeners: artist?.monthlyListeners ?? 0 },
      totalPlays: perDay.reduce((n, r) => n + r.plays, 0),
      uniqueListeners: listeners.length,
      playsPerDay: perDay.map((r) => ({ date: r._id, plays: r.plays })),
      topSongs: top.map((r) => ({ id: String(r._id), title: r.title, plays: r.plays, listeners: r.listeners })),
    };
  },

  /** Daily maintenance: refresh artists' monthlyListeners from real listening data. */
  async refreshMonthlyListeners(now = new Date()) {
    const since = new Date(now.getTime() - 30 * DAY);
    const rows = await ListeningHistory.aggregate([{ $match: { counted: true, playedAt: { $gte: since } } }, { $group: { _id: '$artistId', listeners: { $addToSet: '$userId' } } }, { $project: { n: { $size: '$listeners' } } }]);
    if (rows.length) await Artist.bulkWrite(rows.map((r) => ({ updateOne: { filter: { _id: r._id }, update: { $set: { monthlyListeners: r.n } } } })));
    await Artist.updateMany({ _id: { $nin: rows.map((r) => r._id) } }, { $set: { monthlyListeners: 0 } });
    return rows.length;
  },
};
