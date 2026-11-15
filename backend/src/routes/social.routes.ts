import { Router } from 'express';
import { downloadController as d, notificationController as n, socialController as s } from '../controllers/social.controller.js';
import { authenticate } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import * as v from '../validators/social.validators.js';

export const socialRouter = Router();
socialRouter.use(authenticate);
socialRouter.get('/feed', validate({ query: v.pageQuery }), s.feed);

export const notificationsRouter = Router();
notificationsRouter.use(authenticate);
notificationsRouter.get('/', validate({ query: v.notificationQuery }), n.list);
notificationsRouter.get('/unread-count', n.unreadCount);
notificationsRouter.get('/preferences', n.getPrefs);
notificationsRouter.patch('/preferences', validate({ body: v.prefsBody }), n.setPrefs);
notificationsRouter.patch('/read-all', n.markAllRead);
notificationsRouter.put('/devices', validate({ body: v.fcmBody }), n.registerDevice);
notificationsRouter.delete('/devices/:deviceId', validate({ params: v.deviceParams }), n.unregisterDevice);
notificationsRouter.patch('/:id/read', validate({ params: v.idParams }), n.markRead);

export const downloadsRouter = Router();
downloadsRouter.use(authenticate);
downloadsRouter.get('/', validate({ query: v.downloadListQuery }), d.list);
downloadsRouter.post('/', validate({ body: v.downloadBody }), d.authorize);
downloadsRouter.post('/sync', validate({ body: v.downloadSyncBody }), d.sync);
downloadsRouter.delete('/', validate({ query: v.downloadClearQuery }), d.clear);
downloadsRouter.post('/:id/complete', validate({ params: v.idParams, body: v.downloadCompleteBody }), d.complete);
downloadsRouter.delete('/:id', validate({ params: v.idParams }), d.remove);
