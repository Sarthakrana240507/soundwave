import type { RequestHandler } from 'express';
import { badRequest } from '../utils/errors.js';

/** Rejects Mongo operator injection ({"$gt": ""}) and dotted-path keys in body/params/query. */
function scan(value: unknown, depth = 0): boolean {
  if (depth > 10) return true;
  if (Array.isArray(value)) return value.some((v) => scan(v, depth + 1));
  if (value && typeof value === 'object') {
    return Object.entries(value).some(([k, v]) => k.startsWith('$') || k.includes('.') || scan(v, depth + 1));
  }
  return false;
}

export const noSqlSanitize: RequestHandler = (req, _res, next) => {
  if (scan(req.body) || scan(req.params) || scan(req.query)) {
    return next(badRequest('Request contains disallowed keys'));
  }
  next();
};
