/**
 * LIVE Firebase check. Runs the real API (in-memory MongoDB) with the REAL Firebase identity provider against your Firebase project,
 * using the credentials in backend/.env. It creates ONE throwaway user (a made-up @example.com address, so no email reaches anyone;
 * SMTP is not used) and deletes it again at the end, even if a step fails.
 *
 *   cd backend && npx tsx tests/e2e/firebase-live.ts
 *
 * Needs GOOGLE_APPLICATION_CREDENTIALS (or FIREBASE_SERVICE_ACCOUNT_BASE64) and FIREBASE_WEB_API_KEY in backend/.env.
 * Prints PASS/FAIL per step. Never prints a token, password or key.
 */
import { randomBytes } from 'node:crypto';

process.env.NODE_ENV = 'test'; // relaxes rate limits only; the identity provider below is the real one
process.env.MONGODB_URI = 'mongodb://placeholder/live';
delete process.env.REDIS_URL;

const { default: mongoose } = await import('mongoose');
const { MongoMemoryServer } = await import('mongodb-memory-server');
const { default: request } = await import('supertest');
const { getAuth } = await import('firebase-admin/auth');
const { env } = await import('../../src/config/env.js');
const { createApp } = await import('../../src/app.js');
const { identity } = await import('../../src/services/identity.service.js');
await import('../../src/services/notification.service.js');

if (!env.FIREBASE_WEB_API_KEY || !(env.GOOGLE_APPLICATION_CREDENTIALS || env.FIREBASE_SERVICE_ACCOUNT_BASE64)) {
  console.error('Missing Firebase settings in backend/.env (service account + FIREBASE_WEB_API_KEY).');
  process.exit(2);
}

const mongod = await MongoMemoryServer.create();
await mongoose.connect(mongod.getUri(), { dbName: 'live' });
const app = createApp();

const email = `sw-live-${Date.now()}@example.com`;
const password = `Aa1!${randomBytes(9).toString('hex')}`;
let failed = 0;
const step = async (name: string, fn: () => Promise<void>) => {
  try { await fn(); console.log(`  PASS  ${name}`); } catch (e) { failed++; console.log(`  FAIL  ${name}\n        ${(e as Error).message.slice(0, 300)}`); }
};
const expectEq = (got: unknown, want: unknown, what: string) => { if (got !== want) throw new Error(`${what}: expected ${String(want)}, got ${String(got)}`); };

let uid = '';
let idToken = '';
let refreshToken = '';
let accessToken = '';

console.log('Live Firebase check (credentials from backend/.env)');
try {
  await step('a garbage token is rejected by the real verifier (and the admin SDK initialises from the key)', async () => {
    let rejected = false;
    try { await identity().verifyIdToken('not-a-real-token'); } catch { rejected = true; }
    expectEq(rejected, true, 'garbage token rejected');
  });

  await step('register creates a real Firebase user (no password stored by us)', async () => {
    const r = await request(app).post('/api/v1/auth/register').send({ email, password, displayName: 'Live Check' });
    expectEq(r.status, 201, 'register status');
    uid = (await getAuth().getUserByEmail(email)).uid;
    expectEq(r.body.data.user.emailVerified, false, 'new account is unverified');
  });

  await step('an unverified account cannot sign in (verification is enforced with real Firebase)', async () => {
    const t = await signInWithPassword();
    const r = await request(app).post('/api/v1/auth/login').send({ idToken: t, client: 'mobile', deviceId: 'live-check-device' });
    expectEq(r.status, 403, 'login status');
    expectEq(r.body.error.code, 'EMAIL_NOT_VERIFIED', 'error code');
  });

  await step('after verification, a real Firebase ID token is accepted and a session is issued', async () => {
    await getAuth().updateUser(uid, { emailVerified: true });
    idToken = await signInWithPassword();
    const r = await request(app).post('/api/v1/auth/login').send({ idToken, client: 'mobile', deviceId: 'live-check-device' });
    expectEq(r.status, 200, 'login status');
    expectEq(r.body.data.user.email, email, 'email');
    accessToken = r.body.data.accessToken;
    refreshToken = r.body.data.refreshToken;
    if (!accessToken || !refreshToken) throw new Error('missing tokens');
  });

  await step('the issued access token works on a protected route', async () => {
    const r = await request(app).get('/api/v1/users/me').set('Authorization', `Bearer ${accessToken}`);
    expectEq(r.status, 200, 'status');
    expectEq(r.body.data.email, email, 'email');
  });

  await step('a forged / tampered ID token is rejected', async () => {
    const r = await request(app).post('/api/v1/auth/login').send({ idToken: `${idToken.slice(0, -4)}AAAA`, client: 'mobile', deviceId: 'live-check-device' });
    if (r.status < 400 || r.status >= 500) throw new Error(`expected a 4xx, got ${r.status}`);
  });

  await step('refresh-token rotation works, and the old token is then dead', async () => {
    const r1 = await request(app).post('/api/v1/auth/refresh').send({ refreshToken });
    expectEq(r1.status, 200, 'first refresh');
    const r2 = await request(app).post('/api/v1/auth/refresh').send({ refreshToken });
    expectEq(r2.status, 401, 'reusing the old refresh token');
  });

  await step('password reset link generation works against real Firebase (nothing is emailed)', async () => {
    const link = await identity().generatePasswordResetLink(email);
    if (!link || !/oobCode=/.test(link)) throw new Error('no reset link produced');
  });

  await step('deleting the account removes the Firebase user too', async () => {
    // refreshing rotated the session; sign in again for a fresh access token
    const t = await signInWithPassword();
    const login = await request(app).post('/api/v1/auth/login').send({ idToken: t, client: 'mobile', deviceId: 'live-check-device-2' });
    expectEq(login.status, 200, 'login');
    const del = await request(app).delete('/api/v1/users/me').set('Authorization', `Bearer ${login.body.data.accessToken}`);
    if (del.status >= 300) throw new Error(`delete status ${del.status}`);
    let gone = false;
    try { await getAuth().getUser(uid); } catch { gone = true; }
    expectEq(gone, true, 'Firebase user removed');
  });
} finally {
  // Always remove the throwaway user, whatever happened above.
  try { if (uid) await getAuth().deleteUser(uid); } catch { /* already deleted */ }
  await mongoose.disconnect();
  await mongod.stop();
}

console.log(failed ? `\n${failed} step(s) FAILED` : '\nAll live Firebase checks passed.');
process.exit(failed ? 1 : 0);

async function signInWithPassword(): Promise<string> {
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(env.FIREBASE_WEB_API_KEY!)}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  const body = (await r.json()) as { idToken?: string; error?: { message?: string } };
  if (!body.idToken) throw new Error(`Firebase sign-in failed: ${body.error?.message ?? r.status}`);
  return body.idToken;
}
