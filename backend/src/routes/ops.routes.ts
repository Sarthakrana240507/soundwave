import express, { Router } from 'express';
import { adminOpsController as c, publicOpsController as p } from '../controllers/admin2.controller.js';
import { catalogOpsController as co } from '../controllers/catalogOps.controller.js';
import { authenticate, requireRole } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { subscriptionService } from '../services/subscription.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { idParams } from '../validators/catalog.validators.js';
import * as v from '../validators/admin.validators.js';

export const subscriptionsRouter = Router();
subscriptionsRouter.use(authenticate);
subscriptionsRouter.get('/plans', p.plans);
subscriptionsRouter.get('/me', p.mySubscription);
subscriptionsRouter.post('/checkout', validate({ body: v.checkoutBody }), p.checkout);
subscriptionsRouter.post('/portal', p.portal);
subscriptionsRouter.post('/cancel', p.cancelSubscription);

export const reportsRouter = Router();
reportsRouter.use(authenticate);
reportsRouter.post('/', validate({ body: v.reportBody }), p.report);

export const artistDashboardRouter = Router();
artistDashboardRouter.use(authenticate, requireRole('artist'));
artistDashboardRouter.get('/analytics', validate({ query: v.analyticsQuery }), p.artistAnalytics);
artistDashboardRouter.get('/profile', co.profile);
artistDashboardRouter.patch('/profile', validate({ body: v.artistSelfProfileBody }), co.updateProfile);
artistDashboardRouter.get('/songs', validate({ query: v.artistSongQuery }), co.songs);
artistDashboardRouter.get('/albums', co.albums);
artistDashboardRouter.post('/albums', validate({ body: v.artistAlbumBody }), co.createAlbum);

/** Mounted on the admin router (already behind authenticate + requireRole('admin')). */
export function mountAdminOps(r: Router) {
  r.get('/analytics', validate({ query: v.analyticsQuery }), c.analytics);
  r.get('/users', validate({ query: v.userListQuery }), c.listUsers);
  r.patch('/users/:id', validate({ params: idParams, body: v.updateUserBody }), c.updateUser);
  r.post('/users/:id/plan', validate({ params: idParams, body: v.grantPlanBody }), c.grantPlan);
  r.get('/subscriptions', validate({ query: v.pageQuery }), c.listSubscriptions);
  r.get('/reports', validate({ query: v.reportListQuery }), c.listReports);
  r.patch('/reports/:id', validate({ params: idParams, body: v.resolveReportBody }), c.resolveReport);
  r.get('/artists', validate({ query: v.adminArtistListQuery }), co.adminListArtists);
  r.patch('/artists/:id', validate({ params: idParams, body: v.updateArtistBody }), co.adminUpdateArtist);
  r.get('/albums', validate({ query: v.adminAlbumListQuery }), co.adminListAlbums);
  r.patch('/albums/:id', validate({ params: idParams, body: v.updateAlbumBody }), co.adminUpdateAlbum);
  r.delete('/genres/:id', validate({ params: idParams }), co.adminDeleteGenre);
  r.get('/audit-logs', validate({ query: v.auditQuery }), c.auditLogs);
}

/** Raw-body webhook handler: signature is computed over the exact bytes, so this must run before express.json(). */
export const paymentWebhook = [
  express.raw({ type: '*/*', limit: '100kb' }),
  asyncHandler(async (req, res) => {
    const result = await subscriptionService.handleWebhook(req.body as Buffer, req.header('stripe-signature'));
    res.json({ received: true, ...result });
  }),
];

/** Razorpay's webhook: same raw-body rule, its own signature header and event-id header. */
export const razorpayWebhook = [
  express.raw({ type: '*/*', limit: '100kb' }),
  asyncHandler(async (req, res) => {
    const result = await subscriptionService.handleRazorpayWebhook(req.body as Buffer, req.header('x-razorpay-signature'), req.header('x-razorpay-event-id'));
    res.json({ received: true, ...result });
  }),
];
