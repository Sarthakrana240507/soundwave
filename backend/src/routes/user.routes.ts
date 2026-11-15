import { Router } from 'express';
import { userController as c } from '../controllers/user.controller.js';
import { authenticate } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { updateProfileBody } from '../validators/auth.validators.js';

export const userRouter = Router();
userRouter.use(authenticate);
userRouter.get('/me', c.me);
userRouter.patch('/me', validate({ body: updateProfileBody }), c.updateMe);
userRouter.delete('/me', c.deleteMe);
