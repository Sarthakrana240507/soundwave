import { Router } from 'express';
import { roomController as c } from '../controllers/room.controller.js';
import { authenticate } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import * as v from '../validators/room.validators.js';

export const roomsRouter = Router();
roomsRouter.use(authenticate);
roomsRouter.get('/', c.mine);
roomsRouter.post('/', validate({ body: v.createRoomBody }), c.create);
roomsRouter.get('/:code', validate({ params: v.roomCodeParams }), c.get);
roomsRouter.post('/:code/invite', validate({ params: v.roomCodeParams, body: v.inviteBody }), c.invite);
roomsRouter.delete('/:code', validate({ params: v.roomCodeParams }), c.close);
