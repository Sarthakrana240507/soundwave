import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, stat, unlink, copyFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import type { Readable } from 'node:stream';
import { env } from '../config/env.js';

/** Abstraction over where audio bytes live. Only `local` is implemented; cloud drivers plug in here. */
export interface StorageProvider {
  readonly name: 'local';
  putFromFile(key: string, tmpPath: string): Promise<void>;
  putFromStream(key: string, source: Readable): Promise<void>;
  size(key: string): Promise<number | null>;
  read(key: string, range?: { start: number; end: number }): Readable;
  remove(key: string): Promise<void>;
}

class LocalStorage implements StorageProvider {
  readonly name = 'local' as const;
  private root = resolve(env.STORAGE_DIR);

  /** Keys are server-generated, but guard against traversal anyway. */
  private path(key: string) {
    const p = resolve(join(this.root, key));
    if (!p.startsWith(this.root + sep)) throw new Error('Invalid storage key');
    return p;
  }

  async putFromFile(key: string, tmpPath: string) {
    const dest = this.path(key);
    await mkdir(dirname(dest), { recursive: true });
    try {
      await rename(tmpPath, dest);
    } catch {
      await copyFile(tmpPath, dest); // cross-device
      await unlink(tmpPath);
    }
  }

  async putFromStream(key: string, source: Readable) {
    const dest = this.path(key);
    await mkdir(dirname(dest), { recursive: true });
    await new Promise<void>((ok, fail) => {
      const out = createWriteStream(dest);
      source.pipe(out).on('finish', ok).on('error', fail);
      source.on('error', fail);
    });
  }

  async size(key: string) {
    try {
      return (await stat(this.path(key))).size;
    } catch {
      return null;
    }
  }

  read(key: string, range?: { start: number; end: number }) {
    return createReadStream(this.path(key), range);
  }

  async remove(key: string) {
    await unlink(this.path(key)).catch(() => undefined);
  }
}

export const storage: StorageProvider = new LocalStorage();
