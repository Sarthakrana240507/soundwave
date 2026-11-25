import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { clearTestDb, startTestDb, stopTestDb } from '../helpers/db.js';

// The whole app with the DEMO inbox on: config is read once at import, so set the flag before importing any app code.
process.env.MAIL_DEMO = 'true';
const { createApp } = await import('../../src/app.js');
const { loadEnv } = await import('../../src/config/env.js');
const { setIdentityProvider } = await import('../../src/services/identity.service.js');
const { setMailer, getMailer } = await import('../../src/services/mailer.service.js');
const { clearDemoInbox, demoInbox, demoMailer } = await import('../../src/demo/mailDemo.js');
const { FakeIdentity } = await import('../helpers/fakes.js');

const app = createApp();
beforeAll(async () => { await startTestDb(); setIdentityProvider(new FakeIdentity()); });
afterAll(stopTestDb);
beforeEach(async () => { await clearTestDb(); clearDemoInbox(); });

const register = (email: string, displayName = 'Demo Person') => request(app).post('/api/v1/auth/register').send({ email, password: 'Passw0rd1', displayName });

describe('demo inbox (MAIL_DEMO)', () => {
  it('replaces SMTP: the app really uses the demo mailer, and says where to read the email', async () => {
    expect(getMailer()).toBe(demoMailer);
    const res = await register('demo1@example.com');
    expect(res.status).toBe(201);
    expect(res.body.data.verificationEmailSent).toBe(true);
    expect(res.body.data.demoInboxUrl).toMatch(/\/__demo\/mail$/);
    expect(demoInbox()).toHaveLength(1);
    expect(demoInbox()[0]).toMatchObject({ to: 'demo1@example.com', subject: 'Verify your SoundWave email' });
  });

  it('the inbox page lists messages and shows the verification link as a clickable link', async () => {
    await register('demo2@example.com');
    const list = await request(app).get('/__demo/mail');
    expect(list.status).toBe(200);
    expect(list.text).toContain('DEMO INBOX');
    expect(list.text).toContain('Verify your SoundWave email');
    expect(list.text).toContain('demo2@example.com');
    const id = demoInbox()[0]!.id;
    const msg = await request(app).get(`/__demo/mail/${id}`);
    expect(msg.text).toMatch(/<a href="https?:\/\/[^"]+" rel="noopener noreferrer">https?:\/\//); // the link in the body is clickable
    expect(msg.text).toContain('DEMO INBOX');
  });

  it('password-reset email also lands in the inbox, and it never reveals whether an account exists', async () => {
    await register('demo3@example.com');
    clearDemoInbox();
    await request(app).post('/api/v1/auth/forgot-password').send({ email: 'demo3@example.com' });
    await request(app).post('/api/v1/auth/forgot-password').send({ email: 'nobody@example.com' });
    expect(demoInbox().map((m) => m.subject)).toEqual(['Reset your SoundWave password']); // only the real account got one
  });

  it('nothing in a message can inject markup into the page (subject, recipient and body are escaped)', async () => {
    await getMailer().send({ to: '"><img src=x onerror=alert(1)>@x.com', subject: '<script>alert(1)</script>', text: 'hi <b>x</b> https://example.com/a?b=1&c="2"', html: '<p>unused</p>' });
    const list = (await request(app).get('/__demo/mail')).text;
    expect(list).not.toContain('<script>alert');
    expect(list).not.toContain('<img src=x');
    expect(list).toContain('&lt;script&gt;');
    const msg = (await request(app).get(`/__demo/mail/${demoInbox()[0]!.id}`)).text;
    expect(msg).not.toContain('<b>x</b>');
    expect(msg).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(msg).toContain('<a href="https://example.com/a?b=1&amp;c=&quot;2&quot;"'); // quotes in a URL cannot break out of the attribute
  });

  it('pages carry a CSP with no scripts and no upgrade-insecure-requests (so they work over http on a LAN address or emulator)', async () => {
    const csp = (await request(app).get('/__demo/mail')).headers['content-security-policy']!;
    expect(csp).toContain("default-src 'none'");
    expect(csp).not.toContain('upgrade-insecure-requests');
    expect(csp).not.toMatch(/script-src/);
  });

  it('is bounded (200 messages), and an unknown message is a 404', async () => {
    for (let i = 0; i < 205; i++) await demoMailer.send({ to: `u${i}@x.com`, subject: `s${i}`, text: 't', html: 'h' });
    expect(demoInbox()).toHaveLength(200);
    expect(demoInbox()[0]!.subject).toBe('s204'); // newest first
    expect((await request(app).get('/__demo/mail/nope')).status).toBe(404);
  });

  it('refuses to exist in production, and is off unless asked for', () => {
    const base = { MONGODB_URI: 'mongodb://x/y', JWT_ACCESS_SECRET: 'a'.repeat(32), STREAM_URL_SECRET: 'b'.repeat(32) };
    expect(() => loadEnv({ ...base, NODE_ENV: 'production', MAIL_DEMO: 'true' })).toThrow(/must never run in production/);
    expect(loadEnv({ ...base }).MAIL_DEMO).toBe('false');
    setMailer(demoMailer);
  });
});
