import { mkdtempSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createS3Storage, type StorageProvider } from '../../src/services/storage.service.js';
import { startFakeS3, type FakeS3 } from '../helpers/fakeS3.js';

const BUCKET = 'sw-test-bucket';
let s3: FakeS3;
let store: StorageProvider;
const dir = mkdtempSync(join(tmpdir(), 'sw-s3-'));
const bytes = Buffer.from(Array.from({ length: 5000 }, (_, i) => i % 251));
const readAll = async (s: Readable) => { const c: Buffer[] = []; for await (const d of s) c.push(d as Buffer); return Buffer.concat(c); };

beforeAll(async () => {
  s3 = await startFakeS3(BUCKET);
  store = createS3Storage({ bucket: BUCKET, region: 'us-east-1', endpoint: s3.endpoint, forcePathStyle: true, accessKeyId: 'AKIATESTTESTTESTTEST', secretAccessKey: 'test-secret-key' });
});
afterAll(() => s3.close());
beforeEach(() => { s3.objects.clear(); s3.requests.length = 0; s3.failWith(null); });

describe('S3-compatible storage driver (against a fake S3)', () => {
  it('uploads a file, removes the temp copy, and reports the size', async () => {
    const tmp = join(dir, 'up.bin'); writeFileSync(tmp, bytes);
    await store.putFromFile('audio/a1.wav', tmp);
    expect(Buffer.compare(s3.objects.get('audio/a1.wav')!, bytes)).toBe(0);
    expect(existsSync(tmp)).toBe(false);
    expect(await store.size('audio/a1.wav')).toBe(bytes.length);
  });

  it('signs every request (SigV4) and never sends the secret key', async () => {
    const tmp = join(dir, 'sig.bin'); writeFileSync(tmp, bytes);
    await store.putFromFile('audio/sig.wav', tmp);
    await store.size('audio/sig.wav');
    expect(s3.requests.length).toBeGreaterThan(1);
    for (const r of s3.requests) {
      expect(r.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIATESTTESTTESTTEST\//);
      expect(r.authorization).not.toContain('test-secret-key');
    }
  });

  it('streams uploads of unknown length', async () => {
    await store.putFromStream('audio/s1.wav', Readable.from([bytes.subarray(0, 2000), bytes.subarray(2000)]));
    expect(Buffer.compare(s3.objects.get('audio/s1.wav')!, bytes)).toBe(0);
  });

  it('reads whole objects and exact byte ranges (what audio seeking needs)', async () => {
    s3.objects.set('audio/r.wav', bytes);
    expect(Buffer.compare(await readAll(await store.read('audio/r.wav')), bytes)).toBe(0);
    const part = await readAll(await store.read('audio/r.wav', { start: 100, end: 199 }));
    expect(Buffer.compare(part, bytes.subarray(100, 200))).toBe(0);
    expect(s3.requests.at(-1)!.range).toBe('bytes=100-199');
    expect((await readAll(await store.read('audio/r.wav', { start: 4990, end: 4999 }))).length).toBe(10);
  });

  it('a missing object is null; an outage is an error, not "missing"', async () => {
    expect(await store.size('audio/nope.wav')).toBeNull();
    s3.failWith(500);
    await expect(store.size('audio/nope.wav')).rejects.toBeTruthy();
    s3.failWith(403);
    await expect(store.size('audio/nope.wav')).rejects.toBeTruthy();
  });

  it('removes objects and tolerates removing one that is already gone', async () => {
    s3.objects.set('audio/d.wav', bytes);
    await store.remove('audio/d.wav');
    expect(s3.objects.has('audio/d.wav')).toBe(false);
    await expect(store.remove('audio/d.wav')).resolves.toBeUndefined();
  });

  it('refuses keys that could escape or confuse the bucket layout', async () => {
    for (const k of ['', '/abs.wav', '../x.wav', 'audio/../x.wav', 'audio//x.wav', 'audio\\x.wav']) {
      await expect(store.size(k)).rejects.toThrow('Invalid storage key');
    }
    expect(s3.requests).toHaveLength(0);
  });
});
