import type { AuthUser } from './middlewares/auth.js';

declare global {
  namespace Express {
    interface Request {
      id: string;
      user?: AuthUser;
      validated: { body?: any; query?: any; params?: any };
    }
  }
}
export {};
