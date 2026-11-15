import { adminService } from '../services/admin.service.js';
import { subscriptionService } from '../services/subscription.service.js';
import { logger } from '../utils/logger.js';

/** Periodic housekeeping. Idempotent, so running on several instances is safe (just redundant). */
export async function runMaintenance(now = new Date()) {
  const [expired, artists] = await Promise.all([subscriptionService.expireDue(now), adminService.refreshMonthlyListeners(now)]);
  logger.info({ expired, artists }, 'Maintenance complete');
  return { expired, artists };
}

export function startMaintenance(intervalMs = 15 * 60_000) {
  const t = setInterval(() => void runMaintenance().catch((err) => logger.error({ err }, 'Maintenance failed')), intervalMs);
  t.unref();
  return () => clearInterval(t);
}
