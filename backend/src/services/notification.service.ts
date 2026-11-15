import { Types } from 'mongoose';
import { Device, Follow, Notification, Song, User } from '../models/index.js';
import { enqueue, registerHandler } from '../jobs/queue.js';
import { env } from '../config/env.js';
import { notFound } from '../utils/errors.js';
import { decodeCursor } from '../utils/pagination.js';
import { emitToUser } from '../socket/emitter.js';
import { getMailer, type Mail } from './mailer.service.js';
import { getPush } from './push.service.js';

export type NType = 'new_release' | 'artist_update' | 'collaboration' | 'follower' | 'recommendation' | 'security' | 'system';
type PrefKey = 'newRelease' | 'follower' | 'collaboration' | 'recommendation';
/** Which user preference gates each type. null = always delivered (security/system). */
const PREF_FOR: Record<NType, PrefKey | null> = { new_release: 'newRelease', artist_update: 'newRelease', collaboration: 'collaboration', follower: 'follower', recommendation: 'recommendation', security: null, system: null };
/** Types that also go out by email (when the user allows email). Others are in-app + push only, to avoid inbox spam. */
const EMAILED: NType[] = ['security', 'system', 'collaboration'];

export interface NotifyInput {
  userId: string;
  type: NType;
  title: string;
  body?: string;
  data?: Record<string, string>;
  /** Same logical event => same key => delivered at most once per user. */
  idempotencyKey: string;
}

export async function notify(n: NotifyInput): Promise<'sent' | 'duplicate' | 'suppressed'> {
  const user = await User.findById(n.userId).select('notificationPrefs email status').lean();
  if (!user || user.status !== 'active') return 'suppressed';
  const pref = PREF_FOR[n.type];
  if (pref && user.notificationPrefs?.[pref] === false) return 'suppressed';

  let doc;
  try {
    doc = await Notification.create({ userId: n.userId, type: n.type, title: n.title, body: n.body, data: n.data, idempotencyKey: n.idempotencyKey });
  } catch (e) {
    if ((e as { code?: number }).code === 11000) return 'duplicate';
    throw e;
  }
  emitToUser(n.userId, 'notification:new', { id: String(doc._id), type: n.type, title: n.title, body: n.body ?? null, data: n.data ?? null, createdAt: (doc as unknown as { createdAt: Date }).createdAt });
  if (user.notificationPrefs?.push !== false) await enqueue('push', { userId: n.userId, title: n.title, body: n.body, data: { ...n.data, type: n.type, notificationId: String(doc._id) } }, { dedupeKey: `push:${doc._id}` });
  if (EMAILED.includes(n.type) && user.notificationPrefs?.email !== false) {
    await enqueue('email', { to: user.email, subject: n.title, text: `${n.title}\n\n${n.body ?? ''}\n${env.APP_WEB_URL}`, html: `<p><b>${esc(n.title)}</b></p><p>${esc(n.body ?? '')}</p>` } satisfies Mail, { dedupeKey: `email:${doc._id}` });
  }
  return 'sent';
}
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/* ---- job handlers ---- */
registerHandler('push', async (p: { userId: string; title: string; body?: string; data?: Record<string, string> }) => {
  const push = getPush();
  if (!push.isConfigured()) return 'skipped'; // FCM credentials absent: don't pretend it was delivered
  const devices = await Device.find({ userId: p.userId, fcmToken: { $exists: true, $ne: null } }).select('+fcmToken').lean();
  const tokens = devices.map((d) => d.fcmToken!).filter(Boolean);
  if (!tokens.length) return 'skipped';
  const res = await push.send({ tokens, title: p.title, body: p.body, data: p.data });
  if (res.invalidTokens.length) await Device.updateMany({ fcmToken: { $in: res.invalidTokens } }, { $unset: { fcmToken: 1 } });
  return 'done';
});

registerHandler('email', async (mail: Mail) => {
  const mailer = getMailer();
  if (mailer.isConfigured && !mailer.isConfigured()) return 'skipped';
  if (!(await mailer.send(mail))) throw new Error('SMTP delivery failed');
  return 'done';
});

registerHandler('release_fanout', async (p: { songId: string }) => {
  const song: any = await Song.findOne({ _id: p.songId, status: 'approved' }).populate('artistId', 'name').lean(); // eslint-disable-line @typescript-eslint/no-explicit-any
  if (!song) return 'skipped';
  let after: Types.ObjectId | undefined;
  for (;;) {
    const batch = await Follow.find({ targetType: 'artist', targetId: song.artistId._id, ...(after ? { _id: { $gt: after } } : {}) }).sort({ _id: 1 }).limit(500).lean();
    if (!batch.length) break;
    await Promise.all(batch.map((f) => notify({ userId: String(f.followerId), type: 'new_release', title: `New from ${song.artistId.name}`, body: song.title, data: { songId: String(song._id), artistId: String(song.artistId._id) }, idempotencyKey: `release:${song._id}` })));
    after = batch.at(-1)!._id;
  }
  return 'done';
});

export const announceRelease = (songId: string) => enqueue('release_fanout', { songId }, { dedupeKey: `fanout:${songId}` });

/* ---- read API ---- */
const toDto = (n: any) => ({ id: String(n._id), type: n.type, title: n.title, body: n.body ?? null, data: n.data ?? null, read: !!n.readAt, createdAt: n.createdAt }); // eslint-disable-line @typescript-eslint/no-explicit-any

export const notificationService = {
  async list(userId: string, q: { limit: number; cursor?: string; unread?: boolean }) {
    const before = decodeCursor(q.cursor);
    const filter: Record<string, unknown> = { userId, ...(q.unread ? { readAt: null } : {}), ...(before ? { _id: { $lt: before } } : {}) };
    const rows = await Notification.find(filter).sort({ _id: -1 }).limit(q.limit + 1).lean();
    const hasMore = rows.length > q.limit;
    const items = hasMore ? rows.slice(0, q.limit) : rows;
    return { items: items.map(toDto), meta: { nextCursor: hasMore ? String(items.at(-1)!._id) : null, limit: q.limit } };
  },
  unreadCount: (userId: string) => Notification.countDocuments({ userId, readAt: null }),
  async markRead(userId: string, id: string) {
    const n = await Notification.findOneAndUpdate({ _id: id, userId }, { $set: { readAt: new Date() } }, { returnDocument: 'after' }).lean();
    if (!n) throw notFound('Notification');
    return toDto(n);
  },
  async markAllRead(userId: string) {
    return { updated: (await Notification.updateMany({ userId, readAt: null }, { $set: { readAt: new Date() } })).modifiedCount };
  },
  async getPrefs(userId: string) {
    return (await User.findById(userId).select('notificationPrefs').lean())?.notificationPrefs;
  },
  async setPrefs(userId: string, patch: Record<string, boolean>) {
    const $set = Object.fromEntries(Object.entries(patch).map(([k, v]) => [`notificationPrefs.${k}`, v]));
    return (await User.findByIdAndUpdate(userId, { $set }, { returnDocument: 'after' }).select('notificationPrefs').lean())?.notificationPrefs;
  },
  async registerDevice(userId: string, d: { deviceId: string; platform: 'android' | 'ios' | 'web'; fcmToken: string; name?: string }) {
    // a token belongs to exactly one device: detach it from any other record first (e.g. after a re-install or account switch)
    await Device.updateMany({ fcmToken: d.fcmToken, $or: [{ userId: { $ne: userId } }, { deviceId: { $ne: d.deviceId } }] }, { $unset: { fcmToken: 1 } });
    await Device.updateOne({ userId, deviceId: d.deviceId }, { $set: { platform: d.platform, fcmToken: d.fcmToken, name: d.name, lastSeenAt: new Date() } }, { upsert: true });
    return { registered: true };
  },
  async unregisterDevice(userId: string, deviceId: string) {
    await Device.updateOne({ userId, deviceId }, { $unset: { fcmToken: 1 } });
    return { unregistered: true };
  },
};
