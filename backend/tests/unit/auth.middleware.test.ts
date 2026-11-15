import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { authenticate, requireRole, signAccessToken } from '../../src/middlewares/auth.js';
import { errorHandler } from '../../src/middlewares/errorHandler.js';
import { requestId } from '../../src/middlewares/requestId.js';

const app = express();
app.use(requestId);
app.get('/me', authenticate, (req, res) => res.json(req.user));
app.get('/admin', authenticate, requireRole('admin'), (_req, res) => res.json({ ok: true }));
app.use(errorHandler);

const token = (role: 'user' | 'artist' | 'admin') => signAccessToken({ id: 'u1', role, sessionId: 's1' });

describe('authenticate / requireRole', () => {
  it('401 without token', async () => {
    expect((await request(app).get('/me')).status).toBe(401);
  });
  it('401 for tampered token', async () => {
    const bad = jwt.sign({ role: 'admin', sid: 's' }, 'a-different-secret-a-different-secret-1', { subject: 'u1', issuer: 'soundwave' });
    expect((await request(app).get('/me').set('Authorization', `Bearer ${bad}`)).status).toBe(401);
  });
  it('401 for alg=none forgery', async () => {
    const none = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from('{"sub":"u1","role":"admin","sid":"s","iss":"soundwave"}').toString('base64url')}.`;
    expect((await request(app).get('/me').set('Authorization', `Bearer ${none}`)).status).toBe(401);
  });
  it('200 and identity from signed claims', async () => {
    const res = await request(app).get('/me').set('Authorization', `Bearer ${token('user')}`);
    expect(res.body).toEqual({ id: 'u1', role: 'user', sessionId: 's1' });
  });
  it('403 for a regular user on admin route; 200 for admin', async () => {
    expect((await request(app).get('/admin').set('Authorization', `Bearer ${token('user')}`)).status).toBe(403);
    expect((await request(app).get('/admin').set('Authorization', `Bearer ${token('admin')}`)).status).toBe(200);
  });
  it('ignores client-supplied role headers/body', async () => {
    const res = await request(app).get('/admin').set('Authorization', `Bearer ${token('user')}`).set('x-role', 'admin');
    expect(res.status).toBe(403);
  });
});
