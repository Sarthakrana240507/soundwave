import { Job } from '../models/index.js';
import { logger } from '../utils/logger.js';

export type JobType = 'push' | 'email' | 'release_fanout';
export type Handler = (payload: any) => Promise<'done' | 'skipped'>; // eslint-disable-line @typescript-eslint/no-explicit-any

const handlers = new Map<JobType, Handler>();
export const registerHandler = (t: JobType, h: Handler) => handlers.set(t, h);

export async function enqueue(type: JobType, payload: unknown, opts: { dedupeKey?: string; runAt?: Date } = {}) {
  try {
    await Job.create({ type, payload, dedupeKey: opts.dedupeKey, runAt: opts.runAt ?? new Date() });
    return true;
  } catch (e) {
    if ((e as { code?: number }).code === 11000) return false; // same logical job already queued
    throw e;
  }
}

const STALE_LOCK_MS = 5 * 60_000;
const backoffMs = (attempt: number) => Math.min(2 ** attempt * 30_000, 3_600_000);

/** Claims and runs one job. Atomic claim means multiple workers/instances never run the same job twice. */
export async function runOne(now = new Date()): Promise<boolean> {
  const job = await Job.findOneAndUpdate(
    { $or: [{ status: 'pending', runAt: { $lte: now } }, { status: 'processing', lockedAt: { $lt: new Date(now.getTime() - STALE_LOCK_MS) } }] },
    { $set: { status: 'processing', lockedAt: now }, $inc: { attempts: 1 } },
    { sort: { runAt: 1 }, returnDocument: 'after' },
  );
  if (!job) return false;
  const handler = handlers.get(job.type as JobType);
  try {
    if (!handler) throw new Error(`No handler for ${job.type}`);
    const outcome = await handler(job.payload);
    await Job.updateOne({ _id: job._id }, { $set: { status: outcome, finishedAt: new Date() }, $unset: { lockedAt: 1 } });
  } catch (err) {
    const msg = (err as Error).message.slice(0, 500);
    const exhausted = job.attempts >= job.maxAttempts;
    logger.warn({ jobId: String(job._id), type: job.type, attempts: job.attempts, err: msg }, 'Job failed');
    await Job.updateOne(
      { _id: job._id },
      exhausted
        ? { $set: { status: 'failed', lastError: msg, finishedAt: new Date() }, $unset: { lockedAt: 1 } }
        : { $set: { status: 'pending', lastError: msg, runAt: new Date(now.getTime() + backoffMs(job.attempts)) }, $unset: { lockedAt: 1 } },
    );
  }
  return true;
}

/** Process everything currently due (used by tests and graceful shutdown). */
export async function drain(now = new Date(), max = 1000) {
  let n = 0;
  while (n < max && (await runOne(now))) n++;
  return n;
}

export function startWorker(intervalMs = 2000) {
  let busy = false;
  const t = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      await drain(new Date(), 50);
    } catch (err) {
      logger.error({ err }, 'Job worker tick failed');
    } finally {
      busy = false;
    }
  }, intervalMs);
  t.unref();
  return () => clearInterval(t);
}
