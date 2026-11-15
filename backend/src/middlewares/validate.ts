import type { RequestHandler } from 'express';
import type { ZodType } from 'zod';

interface Schemas {
  body?: ZodType;
  query?: ZodType;
  params?: ZodType;
}

/** Parsed (and stripped) values land on req.validated; raw req.* is never trusted afterwards. */
export const validate = (schemas: Schemas): RequestHandler => {
  const handler: RequestHandler = (req, _res, next) => {
    try {
      req.validated = {
        body: schemas.body?.parse(req.body),
        query: schemas.query?.parse(req.query),
        params: schemas.params?.parse(req.params),
      };
      next();
    } catch (e) {
      next(e);
    }
  };
  return Object.assign(handler, { __schemas: schemas });
};
