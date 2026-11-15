import type { z } from 'zod';
import { Album, Download, Playlist, Song, User } from '../models/index.js';
import { AppError, badRequest, forbidden, notFound } from '../utils/errors.js';
import { entitlementsFor } from './entitlement.service.js';
import { signStreamUrl } from './stream.service.js';
import type { downloadBody } from '../validators/social.validators.js';

const LICENSE_DAYS = 30; // offline copies must re-validate online at least this often
const MAX_BATCH = 200;

async function plan(userId: string) {
  const u = await User.findById(userId).select('plan status').lean();
  if (!u || u.status !== 'active') throw forbidden('Account is not available');
  return u.plan;
}

async function resolveSongIds(t: z.infer<typeof downloadBody>['target'], userId: string): Promise<string[]> {
  if (t.type === 'song') return [t.id];
  if (t.type === 'album') {
    if (!(await Album.exists({ _id: t.id, status: 'approved' }))) throw notFound('Album');
    return (await Song.find({ albumId: t.id, status: 'approved' }).sort({ trackNumber: 1 }).select('_id').lean()).map((s) => String(s._id));
  }
  const pl = await Playlist.findById(t.id).lean();
  const can = pl && (String(pl.ownerId) === userId || pl.visibility === 'public' || pl.collaborators.some((c) => String(c.userId) === userId));
  if (!pl || !can) throw notFound('Playlist');
  return pl.items.map((i) => String(i.songId));
}

export const downloadService = {
  /** Authorises downloads (never client-asserted): plan entitlement, quality cap, per-device quota, approved content only. */
  async authorize(userId: string, input: z.infer<typeof downloadBody>) {
    const ent = entitlementsFor(await plan(userId));
    if (!ent.offlineDownloads) throw new AppError(403, 'PREMIUM_REQUIRED', 'Offline downloads require a Premium plan');
    if (input.quality === 'high' && ent.maxAudioQuality !== 'high') throw new AppError(403, 'PREMIUM_REQUIRED', 'High quality requires Premium');

    const ids = (await resolveSongIds(input.target, userId)).slice(0, MAX_BATCH);
    if (!ids.length) throw badRequest('Nothing to download');
    const found = await Song.find({ _id: { $in: ids }, status: 'approved' }).select('+audio.sizeBytes title').lean();
    const order = new Map(ids.map((id, i) => [id, i]));
    const songs = found.sort((x, y) => order.get(String(x._id))! - order.get(String(y._id))!); // keep album/playlist order
    if (!songs.length) throw notFound('Song');

    const existing = await Download.countDocuments({ userId, deviceId: input.deviceId });
    const already = new Set((await Download.find({ userId, deviceId: input.deviceId, songId: { $in: songs.map((s) => s._id) } }).select('songId').lean()).map((d) => String(d.songId)));
    const fresh = songs.filter((s) => !already.has(String(s._id))).length;
    if (existing + fresh > ent.maxDownloadsPerDevice) throw new AppError(403, 'QUOTA_EXCEEDED', 'Download limit for this device reached');

    const licenseExpiresAt = new Date(Date.now() + LICENSE_DAYS * 86_400_000);
    const out = [];
    for (const s of songs) {
      const rec = await Download.findOneAndUpdate(
        { userId, deviceId: input.deviceId, songId: s._id },
        { $set: { quality: input.quality, licenseExpiresAt, status: 'authorized' } },
        { upsert: true, returnDocument: 'after' },
      );
      const signed = signStreamUrl(String(s._id), userId);
      out.push({ downloadId: String(rec._id), songId: String(s._id), title: s.title, sizeBytes: s.audio?.sizeBytes ?? null, url: signed.url, urlExpiresAt: signed.expiresAt, licenseExpiresAt });
    }
    return { items: out, skipped: ids.length - songs.length };
  },

  async list(userId: string, deviceId?: string) {
    const rows = await Download.find({ userId, ...(deviceId ? { deviceId } : {}) }).sort({ _id: -1 }).limit(1000).lean();
    return rows.map((d) => ({ id: String(d._id), songId: String(d.songId), deviceId: d.deviceId, quality: d.quality, status: d.status, sizeBytes: d.sizeBytes ?? null, licenseExpiresAt: d.licenseExpiresAt }));
  },

  async complete(userId: string, id: string, sizeBytes?: number) {
    const d = await Download.findOneAndUpdate({ _id: id, userId, status: { $in: ['authorized', 'completed'] } }, { $set: { status: 'completed', ...(sizeBytes ? { sizeBytes } : {}) } }, { returnDocument: 'after' }).lean();
    if (!d) throw notFound('Download');
    return { id, status: d.status };
  },

  /**
   * Status synchronisation: the device calls this when online. Entitled + still-approved songs get a fresh license window;
   * everything else (plan lapsed, song removed) is revoked so the client deletes the local copy.
   */
  async sync(userId: string, deviceId: string) {
    const ent = entitlementsFor(await plan(userId));
    const records = await Download.find({ userId, deviceId }).lean();
    const live = new Set((await Song.find({ _id: { $in: records.map((r) => r.songId) }, status: 'approved' }).select('_id').lean()).map((s) => String(s._id)));
    const licenseExpiresAt = new Date(Date.now() + LICENSE_DAYS * 86_400_000);
    const results = [];
    for (const r of records) {
      const ok = ent.offlineDownloads && live.has(String(r.songId));
      if (ok) await Download.updateOne({ _id: r._id }, { $set: { licenseExpiresAt, ...(r.status === 'revoked' ? { status: 'authorized' } : {}) } });
      else if (r.status !== 'revoked') await Download.updateOne({ _id: r._id }, { $set: { status: 'revoked' } });
      results.push({ id: String(r._id), songId: String(r.songId), action: ok ? 'keep' : 'delete_local', licenseExpiresAt: ok ? licenseExpiresAt : null });
    }
    return results;
  },

  async remove(userId: string, id: string) {
    if (!(await Download.deleteOne({ _id: id, userId })).deletedCount) throw notFound('Download');
  },
  async removeAll(userId: string, deviceId: string) {
    return { deleted: (await Download.deleteMany({ userId, deviceId })).deletedCount };
  },
};
