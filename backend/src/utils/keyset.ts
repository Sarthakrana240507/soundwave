import { Types } from 'mongoose';
import { badRequest } from './errors.js';

type Kind = 'date' | 'number';

export function encodeCursor(value: unknown, id: unknown): string {
  const v = value instanceof Date ? value.toISOString() : value;
  return Buffer.from(JSON.stringify([v, String(id)])).toString('base64url');
}

function decodeCursor(cursor: string, kind: Kind): { value: Date | number; id: Types.ObjectId } {
  try {
    const [v, id] = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as [string | number, string];
    if (!Types.ObjectId.isValid(id)) throw new Error('id');
    const value = kind === 'date' ? new Date(v) : Number(v);
    if (Number.isNaN(+value)) throw new Error('value');
    return { value, id: new Types.ObjectId(id) };
  } catch {
    throw badRequest('Invalid cursor');
  }
}

/** Keyset ("seek") filter for a descending sort on `field` with _id as tie-breaker. O(log n) per page, stable under inserts. */
export function keysetFilter(field: string, cursor: string | undefined, kind: Kind): Record<string, unknown> {
  if (!cursor) return {};
  const { value, id } = decodeCursor(cursor, kind);
  return { $or: [{ [field]: { $lt: value } }, { [field]: value, _id: { $lt: id } }] };
}

/** Fetch limit+1 rows, then trim and compute the next cursor. */
export function keysetResult<T extends { _id: unknown }>(rows: T[], limit: number, field: keyof T) {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const last = items.at(-1);
  return { items, meta: { nextCursor: hasMore && last ? encodeCursor(last[field], last._id) : null, limit } };
}
