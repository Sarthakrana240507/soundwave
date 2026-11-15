import { AuditLog } from '../models/index.js';
import { logger } from '../utils/logger.js';
import type { Request } from 'express';

/** Fire-and-log: an audit write failure must not turn a successful admin action into an error, but is never silent. */
export async function audit(req: Request, action: string, target?: { type: string; id: string }, before?: unknown, after?: unknown) {
  try {
    await AuditLog.create({
      actorId: req.user!.id,
      action,
      targetType: target?.type,
      targetId: target?.id,
      before,
      after,
      ip: req.ip,
      requestId: String(req.id),
    });
  } catch (err) {
    logger.error({ err, action }, 'Audit log write failed');
  }
}
