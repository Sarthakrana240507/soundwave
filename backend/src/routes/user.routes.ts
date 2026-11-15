import { Router } from 'express';
import { userController as c } from '../controllers/user.controller.js';
import { authenticate } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { socialController as s } from '../controllers/social.controller.js';
import { idParams, pageQuery } from '../validators/social.validators.js';
import { updateProfileBody } from '../validators/auth.validators.js';

export const userRouter = Router();
userRouter.use(authenticate);
userRouter.get('/me', c.me);
userRouter.patch('/me', validate({ body: updateProfileBody }), c.updateMe);
userRouter.delete('/me', c.deleteMe);

// social (after /me so 'me' is never parsed as an id)
userRouter.get('/:id', validate({ params: idParams }), s.profile);
userRouter.get('/:id/playlists', validate({ params: idParams }), s.playlists);
userRouter.get('/:id/activity', validate({ params: idParams, query: pageQuery }), s.activity);
userRouter.post('/:id/follow', validate({ params: idParams }), s.follow);
userRouter.delete('/:id/follow', validate({ params: idParams }), s.unfollow);
