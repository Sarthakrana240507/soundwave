import { Router } from 'express';
import { adminRouter } from './admin.routes.js';
import { authRouter } from './auth.routes.js';
import { albumsRouter, artistsRouter, genresRouter, songsRouter } from './catalog.routes.js';
import { healthRouter } from './health.routes.js';
import { userRouter } from './user.routes.js';

export const apiRouter = Router();
apiRouter.use('/health', healthRouter);
apiRouter.use('/auth', authRouter);
apiRouter.use('/users', userRouter);
apiRouter.use('/songs', songsRouter);
apiRouter.use('/albums', albumsRouter);
apiRouter.use('/artists', artistsRouter);
apiRouter.use('/genres', genresRouter);
apiRouter.use('/admin', adminRouter);
