import type { Request } from 'express';
import type { z } from 'zod';
import { adminService as a } from '../services/admin.service.js';
import { audit } from '../services/audit.service.js';
import { billingService as billing } from '../services/billing.service.js';
import { subscriptionService as sub } from '../services/subscription.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { created, ok } from '../utils/response.js';
import type * as v from '../validators/admin.validators.js';

const uid = (r: Request) => r.user!.id;
const id = (r: Request) => (r.validated.params as { id: string }).id;
const q = <T>(r: Request) => r.validated.query as T;
const b = <T>(r: Request) => r.validated.body as T;

export const adminOpsController = {
  analytics: asyncHandler(async (req, res) => ok(res, await a.analytics(q<z.infer<typeof v.analyticsQuery>>(req).days))),
  listUsers: asyncHandler(async (req, res) => {
    const r = await a.listUsers(q(req));
    ok(res, r.items, r.meta);
  }),
  updateUser: asyncHandler(async (req, res) => {
    const r = await a.updateUser(uid(req), id(req), b(req));
    await audit(req, 'user.update', { type: 'user', id: id(req) }, r.before, r.after);
    ok(res, r.user);
  }),
  grantPlan: asyncHandler(async (req, res) => {
    const body = b<z.infer<typeof v.grantPlanBody>>(req);
    const r = await sub.grant(id(req), body.plan, body.days);
    await audit(req, 'subscription.grant', { type: 'user', id: id(req) }, undefined, body);
    ok(res, r);
  }),
  listSubscriptions: asyncHandler(async (req, res) => {
    const r = await a.listSubscriptions(q(req));
    ok(res, r.items, r.meta);
  }),
  listReports: asyncHandler(async (req, res) => {
    const r = await a.listReports(q(req));
    ok(res, r.items, r.meta);
  }),
  resolveReport: asyncHandler(async (req, res) => {
    const r = await a.resolveReport(uid(req), id(req), b(req));
    await audit(req, 'report.resolve', { type: 'report', id: id(req) }, undefined, b(req));
    ok(res, r);
  }),
  auditLogs: asyncHandler(async (req, res) => {
    const r = await a.auditLogs(q(req));
    ok(res, r.items, r.meta);
  }),
};

export const publicOpsController = {
  report: asyncHandler(async (req, res) => created(res, await a.createReport(uid(req), b(req)))),
  plans: asyncHandler(async (_req, res) => ok(res, sub.plans())),
  mySubscription: asyncHandler(async (req, res) => ok(res, await sub.me(uid(req)))),
  checkout: asyncHandler(async (req, res) => ok(res, await billing.createCheckout(uid(req), b<z.infer<typeof v.checkoutBody>>(req).plan))),
  portal: asyncHandler(async (req, res) => ok(res, await billing.createPortal(uid(req)))),
  cancelSubscription: asyncHandler(async (req, res) => ok(res, await billing.cancel(uid(req)))),
  artistAnalytics: asyncHandler(async (req, res) => ok(res, await a.artistAnalytics(uid(req), q<z.infer<typeof v.analyticsQuery>>(req).days))),
};
