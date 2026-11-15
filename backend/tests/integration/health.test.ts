import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { startTestDb, stopTestDb } from '../helpers/db.js';

const app = createApp();
beforeAll(startTestDb);
afterAll(stopTestDb);

describe('health & platform middleware', () => {
  it('liveness is ok', async () => {
    const res = await request(app).get('/api/v1/health/live');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  it('readiness reports mongo up and redis unconfigured', async () => {
    const res = await request(app).get('/api/v1/health/ready');
    expect(res.status).toBe(200);
    expect(res.body.checks).toEqual({ mongo: true, redis: null });
  });

  it('returns a uniform 404 envelope with request id', async () => {
    const res = await request(app).get('/api/v1/nope');
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(res.body.requestId).toBeTruthy();
    expect(res.headers['x-request-id']).toBe(res.body.requestId);
  });

  it('sets security headers and hides x-powered-by', async () => {
    const res = await request(app).get('/api/v1/health/live');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('rejects NoSQL operator injection in body', async () => {
    const res = await request(app).post('/api/v1/health/live').send({ email: { $gt: '' } });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/disallowed keys/);
  });

  it('returns 400 for malformed JSON', async () => {
    const res = await request(app).post('/api/v1/x').set('content-type', 'application/json').send('{bad');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_JSON');
  });
});
