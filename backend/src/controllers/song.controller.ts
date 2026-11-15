import type { Request } from 'express';
import type { z } from 'zod';
import { unlink } from 'node:fs/promises';
import { audit } from '../services/audit.service.js';
import { songService } from '../services/song.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { created, ok } from '../utils/response.js';
import type * as v from '../validators/catalog.validators.js';

const actor = (req: Request) => ({ id: req.user!.id, role: req.user!.role });
const idOf = (req: Request) => (req.validated.params as z.infer<typeof v.idParams>).id;

export const songController = {
  /** Body is validated after the multipart upload is parsed; temp file is cleaned up if validation fails. */
  create: asyncHandler(async (req, res) => {
    const input = req.validated.body as z.infer<typeof v.createSongBody>;
    const dto = await songService.create(actor(req), input, req.audioUpload!);
    await audit(req, 'song.create', { type: 'song', id: dto.id }, undefined, { title: dto.title, status: dto.status });
    created(res, dto);
  }),
  update: asyncHandler(async (req, res) => {
    const dto = await songService.update(actor(req), idOf(req), req.validated.body as z.infer<typeof v.adminUpdateSongBody>);
    if (req.user!.role === 'admin') await audit(req, 'song.update', { type: 'song', id: dto.id }, undefined, req.validated.body);
    ok(res, dto);
  }),
  remove: asyncHandler(async (req, res) => {
    await songService.remove(actor(req), idOf(req));
    await audit(req, 'song.delete', { type: 'song', id: idOf(req) });
    ok(res, { deleted: true });
  }),
  adminList: asyncHandler(async (req, res) => {
    const { items, meta } = await songService.adminList(req.validated.query as z.infer<typeof v.adminSongListQuery>);
    ok(res, items, meta);
  }),
};

/** Remove the multipart temp file when validation rejects the request before the controller runs. */
export const cleanupUploadOnError = (err: unknown, req: Request, _res: unknown, next: (e?: unknown) => void) => {
  if (req.audioUpload) void unlink(req.audioUpload.path).catch(() => undefined);
  next(err);
};
