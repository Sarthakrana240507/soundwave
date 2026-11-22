import request from 'supertest';
import type { Response } from 'superagent';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { generateWav } from '../../src/utils/wav.js';
import { clearTestDb, startTestDb, stopTestDb } from '../helpers/db.js';
import { startFakeS3 } from '../helpers/fakeS3.js';

// The whole app, configured for the S3 driver before any app code is imported (config is read once at import time).
const s3 = await startFakeS3('sw-app-bucket');
Object.assign(process.env, { STORAGE_DRIVER: 's3', S3_BUCKET: 'sw-app-bucket', S3_REGION: 'us-east-1', S3_ENDPOINT: s3.endpoint, S3_FORCE_PATH_STYLE: 'true', S3_ACCESS_KEY_ID: 'AKIATESTTESTTESTTEST', S3_SECRET_ACCESS_KEY: 'test-secret-key' });
const { createApp } = await import('../../src/app.js');
const { storage } = await import('../../src/services/storage.service.js');
const { makeCatalog, makeUser } = await import('../helpers/catalog.js');

const app = createApp();
const wav = generateWav(1, 440);
beforeAll(startTestDb);
afterAll(async () => { await stopTestDb(); await s3.close(); });
beforeEach(clearTestDb);

const collect = (r: Response, cb: (e: Error | null, b: Buffer) => void) => { const c: Buffer[] = []; r.on('data', (d: Buffer) => c.push(d)); r.on('end', () => cb(null, Buffer.concat(c))); };

describe('uploads and streaming with STORAGE_DRIVER=s3', () => {
  it('stores the upload in the bucket, streams it (with Range) from there, and deletes it from there', async () => {
    expect(storage.name).toBe('s3');
    const admin = await makeUser('admin'); const cat = await makeCatalog();
    const up = await request(app).post('/api/v1/songs').set(admin.auth)
      .field('title', 'Cloud Song').field('durationSec', '1').field('license', 'CC0').field('artistId', String(cat.artist._id)).field('albumId', String(cat.album._id))
      .attach('audio', wav, 'a.wav');
    expect(up.status).toBe(201);
    const id = up.body.data.id as string;
    expect([...s3.objects.keys()].filter((k) => k.startsWith('audio/'))).toHaveLength(1);

    const full = await request(app).get(`/api/v1/songs/${id}/stream`).set(admin.auth).buffer(true).parse(collect);
    expect(full.status).toBe(200);
    expect(Buffer.compare(full.body as Buffer, wav)).toBe(0);

    const part = await request(app).get(`/api/v1/songs/${id}/stream`).set(admin.auth).set('Range', 'bytes=100-199').buffer(true).parse(collect);
    expect(part.status).toBe(206);
    expect(part.headers['content-range']).toBe(`bytes 100-199/${wav.length}`);
    expect(Buffer.compare(part.body as Buffer, wav.subarray(100, 200))).toBe(0);

    // listeners still need a valid token; the bucket is never exposed to the client
    expect((await request(app).get(`/api/v1/songs/${id}/stream`)).status).toBe(401);

    await request(app).delete(`/api/v1/songs/${id}`).set(admin.auth).expect(200);
    expect([...s3.objects.keys()].filter((k) => k.startsWith('audio/'))).toHaveLength(0);
  });

  it('answers 404 MEDIA_MISSING when the object is gone, and does not mask a storage outage as "missing"', async () => {
    const admin = await makeUser('admin'); const cat = await makeCatalog();
    const up = await request(app).post('/api/v1/songs').set(admin.auth)
      .field('title', 'Gone').field('durationSec', '1').field('license', 'CC0').field('artistId', String(cat.artist._id)).field('albumId', String(cat.album._id))
      .attach('audio', wav, 'a.wav');
    const id = up.body.data.id as string;
    s3.failWith(500);
    expect((await request(app).get(`/api/v1/songs/${id}/stream`).set(admin.auth)).status).toBeGreaterThanOrEqual(500);
    s3.failWith(null);
    s3.objects.clear();
    const gone = await request(app).get(`/api/v1/songs/${id}/stream`).set(admin.auth);
    expect(gone.status).toBe(404);
    expect(gone.body.error.code).toBe('MEDIA_MISSING');
  });
});
