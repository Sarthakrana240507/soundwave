import type { Request } from 'express';
import type { z } from 'zod';
import { downloadService as d } from '../services/download.service.js';
import { notificationService as n } from '../services/notification.service.js';
import { socialService as s } from '../services/social.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { created, ok } from '../utils/response.js';
import type * as v from '../validators/social.validators.js';

const uid = (r: Request) => r.user!.id;
const id = (r: Request) => (r.validated.params as { id: string }).id;
const q = <T>(r: Request) => r.validated.query as T;
const b = <T>(r: Request) => r.validated.body as T;
type Page = z.infer<typeof v.pageQuery>;

export const socialController = {
  follow: asyncHandler(async (req, res) => ok(res, await s.follow(uid(req), id(req)))),
  unfollow: asyncHandler(async (req, res) => ok(res, await s.unfollow(uid(req), id(req)))),
  profile: asyncHandler(async (req, res) => ok(res, await s.profile(uid(req), id(req)))),
  playlists: asyncHandler(async (req, res) => ok(res, await s.playlists(uid(req), id(req)))),
  activity: asyncHandler(async (req, res) => {
    const r = await s.activity(uid(req), id(req), q<Page>(req));
    ok(res, r.items, r.meta);
  }),
  feed: asyncHandler(async (req, res) => {
    const r = await s.feed(uid(req), q<Page>(req));
    ok(res, r.items, r.meta);
  }),
};

export const notificationController = {
  list: asyncHandler(async (req, res) => {
    const r = await n.list(uid(req), q<z.infer<typeof v.notificationQuery>>(req));
    ok(res, r.items, r.meta);
  }),
  unreadCount: asyncHandler(async (req, res) => ok(res, { unread: await n.unreadCount(uid(req)) })),
  markRead: asyncHandler(async (req, res) => ok(res, await n.markRead(uid(req), id(req)))),
  markAllRead: asyncHandler(async (req, res) => ok(res, await n.markAllRead(uid(req)))),
  getPrefs: asyncHandler(async (req, res) => ok(res, await n.getPrefs(uid(req)))),
  setPrefs: asyncHandler(async (req, res) => ok(res, await n.setPrefs(uid(req), b(req)))),
  registerDevice: asyncHandler(async (req, res) => ok(res, await n.registerDevice(uid(req), b(req)))),
  unregisterDevice: asyncHandler(async (req, res) => ok(res, await n.unregisterDevice(uid(req), (req.validated.params as { deviceId: string }).deviceId))),
};

export const downloadController = {
  authorize: asyncHandler(async (req, res) => created(res, await d.authorize(uid(req), b(req)))),
  list: asyncHandler(async (req, res) => ok(res, await d.list(uid(req), q<{ deviceId?: string }>(req).deviceId))),
  complete: asyncHandler(async (req, res) => ok(res, await d.complete(uid(req), id(req), b<{ sizeBytes?: number }>(req).sizeBytes))),
  sync: asyncHandler(async (req, res) => ok(res, await d.sync(uid(req), b<{ deviceId: string }>(req).deviceId))),
  remove: asyncHandler(async (req, res) => {
    await d.remove(uid(req), id(req));
    ok(res, { deleted: true });
  }),
  clear: asyncHandler(async (req, res) => ok(res, await d.removeAll(uid(req), q<{ deviceId: string }>(req).deviceId))),
};
