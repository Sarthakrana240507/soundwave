import type { Request } from 'express';
import { emitToRoom } from '../socket/emitter.js';
import { roomService as r } from '../services/room.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { created, ok } from '../utils/response.js';

const uid = (req: Request) => req.user!.id;
const code = (req: Request) => (req.validated.params as { code: string }).code;

export const roomController = {
  create: asyncHandler(async (req, res) => created(res, await r.create(uid(req), (req.validated.body as { name: string }).name))),
  mine: asyncHandler(async (req, res) => ok(res, await r.myRooms(uid(req)))),
  get: asyncHandler(async (req, res) => ok(res, await r.view(code(req), uid(req)))),
  invite: asyncHandler(async (req, res) => ok(res, await r.invite(uid(req), code(req), (req.validated.body as { userId: string }).userId))),
  close: asyncHandler(async (req, res) => {
    await r.close(uid(req), code(req));
    emitToRoom(`room:${code(req)}`, 'room:closed', { code: code(req) });
    ok(res, { closed: true });
  }),
};
