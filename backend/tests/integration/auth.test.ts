import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { AuditLog, RefreshToken, User } from '../../src/models/index.js';
import { setIdentityProvider } from '../../src/services/identity.service.js';
import { setMailer } from '../../src/services/mailer.service.js';
import { clearTestDb, startTestDb, stopTestDb } from '../helpers/db.js';
import { FakeIdentity, OutboxMailer } from '../helpers/fakes.js';

const app = createApp();
const idp = new FakeIdentity();
const mail = new OutboxMailer();
const PW = 'Str0ngPassw0rd';
const CSRF = ['x-requested-with', 'soundwave'] as const;

beforeAll(async () => {
  await startTestDb();
  setIdentityProvider(idp);
  setMailer(mail);
});
afterAll(stopTestDb);
beforeEach(async () => {
  await clearTestDb();
  idp.users.clear();
  mail.sent.length = 0;
});

async function registerVerified(email = 'a@example.com') {
  await request(app).post('/api/v1/auth/register').send({ email, password: PW, displayName: 'Ana' }).expect(201);
  idp.markVerified(email);
  return idp.signIn(email, PW);
}
const login = (idToken: string, extra: object = {}) =>
  request(app).post('/api/v1/auth/login').send({ idToken, deviceId: 'device-12345', ...extra });

describe('registration & email verification', () => {
  it('registers, stores no password, and sends a verification email', async () => {
    const res = await request(app).post('/api/v1/auth/register').send({ email: 'A@Example.com', password: PW, displayName: 'Ana' });
    expect(res.status).toBe(201);
    expect(res.body.data.user).toMatchObject({ email: 'a@example.com', role: 'user', emailVerified: false });
    expect(res.body.data.verificationEmailSent).toBe(true);
    expect(mail.sent[0]?.subject).toMatch(/Verify/);
    const doc = await User.findOne({ email: 'a@example.com' }).lean();
    expect(JSON.stringify(doc)).not.toContain(PW);
  });

  it('rejects weak passwords and invalid email with field details', async () => {
    const res = await request(app).post('/api/v1/auth/register').send({ email: 'nope', password: 'weak', displayName: '' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.length).toBeGreaterThanOrEqual(3);
  });

  it('rejects duplicate email with 409', async () => {
    await registerVerified();
    const res = await request(app).post('/api/v1/auth/register').send({ email: 'a@example.com', password: PW, displayName: 'X' });
    expect(res.status).toBe(409);
  });

  it('cannot self-assign admin role at registration', async () => {
    const res = await request(app).post('/api/v1/auth/register').send({ email: 'r@example.com', password: PW, displayName: 'R', role: 'admin', emailVerified: true });
    expect(res.status).toBe(201);
    expect(res.body.data.user.role).toBe('user');
    expect(res.body.data.user.emailVerified).toBe(false);
  });

  it('blocks login until email is verified, then allows it', async () => {
    await request(app).post('/api/v1/auth/register').send({ email: 'a@example.com', password: PW, displayName: 'Ana' });
    const token = idp.signIn('a@example.com', PW);
    const blocked = await login(token);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('EMAIL_NOT_VERIFIED');

    idp.markVerified('a@example.com');
    const v = await request(app).post('/api/v1/auth/verify-email').send({ idToken: token });
    expect(v.status).toBe(200);
    expect(v.body.data.emailVerified).toBe(true);
    expect((await login(token)).status).toBe(200);
  });

  it('verify-email refuses when provider says unverified (client flag is not trusted)', async () => {
    await request(app).post('/api/v1/auth/register').send({ email: 'a@example.com', password: PW, displayName: 'Ana' });
    const res = await request(app).post('/api/v1/auth/verify-email').send({ idToken: idp.signIn('a@example.com', PW), emailVerified: true });
    expect(res.status).toBe(400);
  });

  it('resend-verification responds identically for unknown and known emails', async () => {
    await request(app).post('/api/v1/auth/register').send({ email: 'a@example.com', password: PW, displayName: 'Ana' });
    mail.sent.length = 0;
    const known = await request(app).post('/api/v1/auth/resend-verification').send({ email: 'a@example.com' });
    const unknown = await request(app).post('/api/v1/auth/resend-verification').send({ email: 'ghost@example.com' });
    expect(known.status).toBe(202);
    expect(unknown.status).toBe(202);
    expect(known.body).toEqual(unknown.body);
    expect(mail.sent).toHaveLength(1);
  });
});

describe('login, tokens & sessions', () => {
  it('web login sets an HttpOnly SameSite=Strict refresh cookie and keeps the token out of the body', async () => {
    const res = await login(await registerVerified());
    expect(res.status).toBe(200);
    expect(res.body.data.accessToken).toBeTruthy();
    expect(res.body.data.refreshToken).toBeUndefined();
    const cookie = (res.headers['set-cookie'] as unknown as string[])[0]!;
    expect(cookie).toMatch(/sw_refresh=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    expect(cookie).not.toMatch(/Max-Age|Expires/i); // session cookie when rememberMe=false
  });

  it('rememberMe makes the cookie persistent', async () => {
    const res = await login(await registerVerified(), { rememberMe: true });
    expect((res.headers['set-cookie'] as unknown as string[])[0]).toMatch(/Max-Age|Expires/i);
  });

  it('mobile login returns the refresh token in the body, stored only as a hash', async () => {
    const res = await login(await registerVerified(), { client: 'mobile' });
    const raw = res.body.data.refreshToken as string;
    expect(raw).toBeTruthy();
    const stored = await RefreshToken.findOne().lean();
    expect(stored?.tokenHash).not.toBe(raw);
    expect(JSON.stringify(stored)).not.toContain(raw);
  });

  it('Google sign-in creates a profile from the verified token', async () => {
    const token = idp.googleSignIn('g@example.com', 'Gina');
    const res = await request(app).post('/api/v1/auth/google').send({ idToken: token, client: 'mobile' });
    expect(res.status).toBe(200);
    expect(res.body.data.user).toMatchObject({ email: 'g@example.com', displayName: 'Gina', emailVerified: true, role: 'user' });
  });

  it('rejects a forged identity token', async () => {
    expect((await login('fake:not-a-real-uid-0000000000')).status).toBe(401);
  });

  it('rotates refresh tokens and detects reuse by revoking the whole session', async () => {
    const first = (await login(await registerVerified(), { client: 'mobile' })).body.data.refreshToken as string;

    const r1 = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: first });
    expect(r1.status).toBe(200);
    const second = r1.body.data.refreshToken as string;
    expect(second).not.toBe(first);

    // Replaying the rotated-out token = theft signal
    const replay = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: first });
    expect(replay.status).toBe(401);
    expect(replay.body.error.message).toMatch(/reuse/i);

    // ...which also kills the legitimately rotated token
    expect((await request(app).post('/api/v1/auth/refresh').send({ refreshToken: second })).status).toBe(401);
  });

  it('concurrent use of the same refresh token succeeds at most once', async () => {
    const tok = (await login(await registerVerified(), { client: 'mobile' })).body.data.refreshToken as string;
    const results = await Promise.all([1, 2, 3, 4].map(() => request(app).post('/api/v1/auth/refresh').send({ refreshToken: tok })));
    expect(results.filter((r) => r.status === 200).length).toBeLessThanOrEqual(1);
  });

  it('cookie refresh requires the CSRF header', async () => {
    const agent = request.agent(app);
    await agent.post('/api/v1/auth/login').send({ idToken: await registerVerified(), deviceId: 'device-12345' }).expect(200);
    expect((await agent.post('/api/v1/auth/refresh').send({})).status).toBe(403);
    const ok = await agent.post('/api/v1/auth/refresh').set(...CSRF).send({});
    expect(ok.status).toBe(200);
    expect(ok.body.data.accessToken).toBeTruthy();
  });

  it('lists devices, revokes another session, and cannot revoke someone else\'s', async () => {
    const t1 = await registerVerified();
    const a = await login(t1, { client: 'mobile', deviceId: 'device-AAAAA' });
    const b = await login(t1, { client: 'mobile', deviceId: 'device-BBBBB' });
    const list = await request(app).get('/api/v1/auth/sessions').set('Authorization', `Bearer ${a.body.data.accessToken}`);
    expect(list.body.data).toHaveLength(2);
    expect(list.body.data.filter((s: { current: boolean }) => s.current)).toHaveLength(1);

    const other = list.body.data.find((s: { current: boolean }) => !s.current);
    await request(app).delete(`/api/v1/auth/sessions/${other.id}`).set('Authorization', `Bearer ${a.body.data.accessToken}`).expect(200);
    expect((await request(app).post('/api/v1/auth/refresh').send({ refreshToken: b.body.data.refreshToken })).status).toBe(401);

    // another user
    idp.users.clear();
    const t2 = await registerVerified('b@example.com');
    const c = await login(t2, { client: 'mobile' });
    const stranger = await request(app).delete(`/api/v1/auth/sessions/${list.body.data.find((s: { current: boolean }) => s.current).id}`).set('Authorization', `Bearer ${c.body.data.accessToken}`);
    expect(stranger.status).toBe(404);
  });

  it('logout revokes the refresh token', async () => {
    const tok = (await login(await registerVerified(), { client: 'mobile' })).body.data.refreshToken as string;
    await request(app).post('/api/v1/auth/logout').send({ refreshToken: tok }).expect(200);
    expect((await request(app).post('/api/v1/auth/refresh').send({ refreshToken: tok })).status).toBe(401);
  });

  it('suspended users cannot sign in or refresh', async () => {
    const token = await registerVerified();
    const tok = (await login(token, { client: 'mobile' })).body.data.refreshToken as string;
    await User.updateOne({ email: 'a@example.com' }, { status: 'suspended' });
    expect((await login(token)).status).toBe(403);
    expect((await request(app).post('/api/v1/auth/refresh').send({ refreshToken: tok })).status).toBe(401);
  });
});

describe('password reset', () => {
  it('forgot-password does not reveal account existence and sends mail only for real accounts', async () => {
    await registerVerified();
    mail.sent.length = 0;
    const real = await request(app).post('/api/v1/auth/forgot-password').send({ email: 'a@example.com' });
    const fake = await request(app).post('/api/v1/auth/forgot-password').send({ email: 'ghost@example.com' });
    expect(real.status).toBe(202);
    expect(real.body).toEqual(fake.body);
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0]?.subject).toMatch(/Reset/);
  });

  it('reset-password changes the credential via a one-time code', async () => {
    await registerVerified();
    await request(app).post('/api/v1/auth/forgot-password').send({ email: 'a@example.com' });
    const code = /oobCode=([\w-]+)/.exec(mail.sent.at(-1)!.text)![1]!;
    const newPw = 'AnotherStr0ng1';
    await request(app).post('/api/v1/auth/reset-password').send({ oobCode: code, newPassword: newPw }).expect(200);
    expect(() => idp.signIn('a@example.com', PW)).toThrow();
    expect(idp.signIn('a@example.com', newPw)).toBeTruthy();
    expect((await request(app).post('/api/v1/auth/reset-password').send({ oobCode: code, newPassword: newPw })).status).toBe(400);
  });

  it('a password reset ends every existing session, so a stolen refresh token stops working', async () => {
    const token = await registerVerified();
    const phone = (await login(token, { client: 'mobile', deviceId: 'phone-1111' })).body.data.refreshToken as string;
    const tablet = (await login(token, { client: 'mobile', deviceId: 'tablet-222' })).body.data.refreshToken as string;

    await request(app).post('/api/v1/auth/forgot-password').send({ email: 'a@example.com' });
    const code = /oobCode=([\w-]+)/.exec(mail.sent.at(-1)!.text)![1]!;
    await request(app).post('/api/v1/auth/reset-password').send({ oobCode: code, newPassword: 'AnotherStr0ng1' }).expect(200);

    for (const t of [phone, tablet]) expect((await request(app).post('/api/v1/auth/refresh').send({ refreshToken: t })).status, 'old session must be dead').toBe(401);
    expect(await AuditLog.countDocuments({ action: 'auth.password_reset' })).toBe(1);

    // the owner can sign in again with the new password
    const fresh = await login(idp.signIn('a@example.com', 'AnotherStr0ng1'), { client: 'mobile', deviceId: 'phone-4444' });
    expect(fresh.status).toBe(200);
  });

  it('a reset for one account never touches another account\'s sessions', async () => {
    const a = await registerVerified('a@example.com');
    const b = await registerVerified('b@example.com');
    const bRefresh = (await login(b, { client: 'mobile', deviceId: 'phone-bbbb' })).body.data.refreshToken as string;
    await login(a, { client: 'mobile', deviceId: 'phone-aaaa' });
    await request(app).post('/api/v1/auth/forgot-password').send({ email: 'a@example.com' });
    const code = /oobCode=([\w-]+)/.exec(mail.sent.at(-1)!.text)![1]!;
    await request(app).post('/api/v1/auth/reset-password').send({ oobCode: code, newPassword: 'AnotherStr0ng1' }).expect(200);
    expect((await request(app).post('/api/v1/auth/refresh').send({ refreshToken: bRefresh })).status).toBe(200);
  });
});

describe('profile & account deletion', () => {
  it('requires auth, returns the profile, and ignores privileged fields', async () => {
    expect((await request(app).get('/api/v1/users/me')).status).toBe(401);
    const { body } = await login(await registerVerified(), { client: 'mobile' });
    const auth = { Authorization: `Bearer ${body.data.accessToken}` };

    const bad = await request(app).patch('/api/v1/users/me').set(auth).send({ role: 'admin' });
    expect(bad.status).toBe(400); // strict schema rejects unknown/privileged keys

    const upd = await request(app).patch('/api/v1/users/me').set(auth).send({ displayName: 'New Name', username: 'ana_01', privacy: { hideListeningActivity: true } });
    expect(upd.status).toBe(200);
    expect(upd.body.data).toMatchObject({ displayName: 'New Name', username: 'ana_01', role: 'user' });
    expect(upd.body.data.privacy.hideListeningActivity).toBe(true);
  });

  it('username uniqueness yields 409', async () => {
    const a = await login(await registerVerified('a@example.com'), { client: 'mobile' });
    await request(app).patch('/api/v1/users/me').set('Authorization', `Bearer ${a.body.data.accessToken}`).send({ username: 'taken_name' }).expect(200);
    const b = await login(await registerVerified('b@example.com'), { client: 'mobile' });
    const res = await request(app).patch('/api/v1/users/me').set('Authorization', `Bearer ${b.body.data.accessToken}`).send({ username: 'taken_name' });
    expect(res.status).toBe(409);
  });

  it('deleting an account removes identity, anonymises PII and revokes sessions', async () => {
    const { body } = await login(await registerVerified(), { client: 'mobile' });
    await request(app).delete('/api/v1/users/me').set('Authorization', `Bearer ${body.data.accessToken}`).expect(200);
    expect(idp.users.size).toBe(0);
    const doc = await User.findOne({ status: 'deleted' }).lean();
    expect(doc?.email).toMatch(/deleted/);
    expect(doc?.displayName).toBe('Deleted user');
    expect((await request(app).post('/api/v1/auth/refresh').send({ refreshToken: body.data.refreshToken })).status).toBe(401);
  });
});
