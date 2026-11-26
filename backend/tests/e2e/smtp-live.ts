/**
 * LIVE SMTP check: uses the SMTP_* settings in backend/.env to (1) connect and log in, (2) send ONE real test email, (3) send the real
 * verification template with a dummy link, so you can see exactly what users will receive. Nothing else is emailed.
 *
 *   cd backend && npx tsx tests/e2e/smtp-live.ts                       # sends to SMTP_USER (yourself)
 *   SMTP_TEST_TO=someone@example.com npx tsx tests/e2e/smtp-live.ts   # or to another address you own
 *
 * Prints PASS/FAIL per step. Never prints the password. MAIL_DEMO is ignored here (this is the real transport).
 */
import nodemailer from 'nodemailer';

process.env.MAIL_DEMO = 'false';
const { env } = await import('../../src/config/env.js');
const { templates } = await import('../../src/services/mailer.service.js');

if (!env.SMTP_HOST) { console.error('SMTP_HOST is not set in backend/.env'); process.exit(2); }
const to = process.env.SMTP_TEST_TO || env.SMTP_USER;
if (!to || !/@/.test(to)) { console.error('Set SMTP_USER (or SMTP_TEST_TO) to an address you own'); process.exit(2); }

const transport = nodemailer.createTransport({
  host: env.SMTP_HOST, port: env.SMTP_PORT, secure: env.SMTP_PORT === 465, requireTLS: env.SMTP_PORT !== 465 && env.SMTP_PORT !== 25,
  auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined, connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000,
});

let failed = 0;
const step = async (name: string, fn: () => Promise<string | void>) => {
  try { const extra = await fn(); console.log(`  PASS  ${name}${extra ? ` (${extra})` : ''}`); } catch (e) {
    failed++;
    const msg = (e as Error).message.replace(env.SMTP_PASS ?? '\u0000', '<hidden>');
    console.log(`  FAIL  ${name}\n        ${msg.slice(0, 300)}`);
  }
};

console.log(`Live SMTP check: ${env.SMTP_HOST}:${env.SMTP_PORT} as ${env.SMTP_USER ?? '(no login)'}, from ${env.MAIL_FROM}, to ${to}`);
await step('connect, encrypt and log in', async () => { await transport.verify(); });
await step('send a plain test email', async () => {
  const r = await transport.sendMail({ from: env.MAIL_FROM, to, subject: 'SoundWave SMTP test', text: `This is a test from SoundWave's SMTP check (${new Date().toISOString()}). If you can read it, email works.` });
  const preview = nodemailer.getTestMessageUrl(r); // only for Ethereal (demo) accounts: where to read the message
  return `accepted: ${r.accepted.length}, rejected: ${r.rejected.length}${preview ? `, read it at ${preview}` : ''}`;
});
await step('send the real verification email template (dummy link)', async () => {
  const m = templates.verification(to, 'SoundWave tester', 'https://example.com/this-is-a-test-link-from-the-smtp-check');
  const r = await transport.sendMail({ from: env.MAIL_FROM, ...m });
  const preview = nodemailer.getTestMessageUrl(r);
  return `accepted: ${r.accepted.length}${preview ? `, read it at ${preview}` : ''}`;
});
transport.close();
console.log(failed ? `\n${failed} step(s) FAILED` : env.SMTP_HOST === 'smtp.ethereal.email' ? '\nAll SMTP checks passed (demo account: nothing was delivered; open the links above to read the messages).' : `\nAll SMTP checks passed. Look in ${to}'s inbox (and spam folder) for 2 messages.`);
process.exit(failed ? 1 : 0);
