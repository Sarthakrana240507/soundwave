import { open, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import type { RequestHandler } from 'express';
import multer from 'multer';
import { env } from '../config/env.js';
import { badRequest } from '../utils/errors.js';

type AudioMime = 'audio/mpeg' | 'audio/mp4' | 'audio/ogg' | 'audio/flac' | 'audio/wav';

/** Detect real type from magic bytes — the client-declared Content-Type/extension is never trusted. */
export function sniffAudio(head: Buffer): { mime: AudioMime; ext: string } | null {
  const s = (a: number, b: number) => head.subarray(a, b).toString('latin1');
  if (s(0, 3) === 'ID3' || (head[0] === 0xff && ((head[1] ?? 0) & 0xe0) === 0xe0)) return { mime: 'audio/mpeg', ext: 'mp3' };
  if (s(0, 4) === 'RIFF' && s(8, 12) === 'WAVE') return { mime: 'audio/wav', ext: 'wav' };
  if (s(0, 4) === 'OggS') return { mime: 'audio/ogg', ext: 'ogg' };
  if (s(0, 4) === 'fLaC') return { mime: 'audio/flac', ext: 'flac' };
  if (s(4, 8) === 'ftyp') return { mime: 'audio/mp4', ext: 'm4a' };
  return null;
}

const uploader = multer({
  dest: tmpdir(), // streamed to disk, never buffered in memory
  limits: { fileSize: env.UPLOAD_MAX_MB * 1024 * 1024, files: 1, fields: 20, fieldSize: 10_000 },
});

export const uploadAudio: RequestHandler = Object.assign((req: Parameters<RequestHandler>[0], res: Parameters<RequestHandler>[1], next: Parameters<RequestHandler>[2]) => {
  uploader.single('audio')(req, res, async (err) => {
    if (err) {
      if (err instanceof multer.MulterError) {
        return next(badRequest(err.code === 'LIMIT_FILE_SIZE' ? `Audio exceeds ${env.UPLOAD_MAX_MB}MB limit` : err.message));
      }
      return next(err);
    }
    if (!req.file) return next(badRequest('Audio file is required (field "audio")'));
    const fh = await open(req.file.path, 'r');
    try {
      const buf = Buffer.alloc(16);
      await fh.read(buf, 0, 16, 0);
      const kind = sniffAudio(buf);
      if (!kind) {
        await unlink(req.file.path).catch(() => undefined);
        return next(badRequest('Unsupported or corrupt audio file (allowed: mp3, wav, ogg, flac, m4a)'));
      }
      req.audioUpload = { path: req.file.path, size: req.file.size, ...kind };
      next();
    } catch (e) {
      next(e);
    } finally {
      await fh.close();
    }
  });
}, { __multipart: 'audio' as const });
