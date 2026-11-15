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

declare global {
  namespace Express {
    interface Request {
      audioUpload?: { path: string; size: number; mime: 'audio/mpeg' | 'audio/mp4' | 'audio/ogg' | 'audio/flac' | 'audio/wav'; ext: string };
    }
  }
}

declare global {
  namespace Express {
    interface Request {
      streamUserId?: string;
    }
  }
}
