import { Router } from 'express';
import { adminRouter } from './admin.routes.js';
import { authRouter } from './auth.routes.js';
import { albumsRouter, artistsRouter, genresRouter, songsRouter } from './catalog.routes.js';
import { historyRouter, libraryRouter, playlistsRouter } from './library.routes.js';
import { searchRouter } from './search.routes.js';
import { recommendationRouter } from './recommendation.routes.js';
import { downloadsRouter, notificationsRouter, socialRouter } from './social.routes.js';
import { artistDashboardRouter, reportsRouter, subscriptionsRouter } from './ops.routes.js';
import { roomsRouter } from './room.routes.js';
import { healthRouter } from './health.routes.js';
import { userRouter } from './user.routes.js';

export const mounts: [string, Router][] = [
  ['/health', healthRouter],
  ['/auth', authRouter],
  ['/users', userRouter],
  ['/songs', songsRouter],
  ['/albums', albumsRouter],
  ['/artists', artistsRouter],
  ['/genres', genresRouter],
  ['/admin', adminRouter],
  ['/playlists', playlistsRouter],
  ['/library', libraryRouter],
  ['/history', historyRouter],
  ['/search', searchRouter],
  ['/recommendations', recommendationRouter],
  ['/social', socialRouter],
  ['/notifications', notificationsRouter],
  ['/downloads', downloadsRouter],
  ['/subscriptions', subscriptionsRouter],
  ['/reports', reportsRouter],
  ['/artist-dashboard', artistDashboardRouter],
  ['/rooms', roomsRouter],
];

export const apiRouter = Router();
for (const [prefix, router] of mounts) apiRouter.use(prefix, router);
