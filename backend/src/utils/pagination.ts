import { Types } from 'mongoose';
import { badRequest } from './errors.js';

/** Cursor = last seen _id (ObjectIds are time-ordered, so _id desc == newest first). */
export function decodeCursor(cursor?: string): Types.ObjectId | undefined {
  if (!cursor) return undefined;
  if (!Types.ObjectId.isValid(cursor)) throw badRequest('Invalid cursor');
  return new Types.ObjectId(cursor);
}

export function buildPage<T extends { _id: unknown }>(rows: T[], limit: number) {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const last = items[items.length - 1];
  return { items, meta: { nextCursor: hasMore && last ? String(last._id) : null, limit } };
}
