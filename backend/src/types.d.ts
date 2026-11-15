import type { AuthUser } from './middlewares/auth.js';

declare global {
  namespace Express {
    interface Request {
      id: string;
      user?: AuthUser;
      validated: { body?: unknown; query?: unknown; params?: unknown };
    }
  }
}
export {};
