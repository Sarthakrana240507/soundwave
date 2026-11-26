/**
 * DEMO SMTP account. Creates a throwaway Ethereal account (https://ethereal.email, run by the Nodemailer project): real SMTP credentials
 * that accept mail exactly like Gmail would but NEVER deliver it; you read the messages on ethereal.email instead. It lets the real
 * SMTP code path (STARTTLS, login, sending) be exercised without a mail provider.
 *
 *   cd backend && npx tsx tests/e2e/smtp-demo-account.ts
 *
 * Writes SMTP_* and MAIL_FROM to backend/.env ONLY if SMTP_HOST is not already set (it never overwrites real settings).
 * Ethereal is a third-party service: in development, any email the app sends (e.g. verification links for test sign-ups) goes there.
 * Do not use it with real users' data, and replace it with a real provider before launch.
 */
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import nodemailer from 'nodemailer';

const envFile = join(import.meta.dirname, '../../.env');
const current = (() => { try { return readFileSync(envFile, 'utf8'); } catch { return ''; } })();
if (/^SMTP_HOST=.+/m.test(current)) {
  console.error('backend/.env already has SMTP_HOST set; not touching it. Remove the SMTP_* lines first if you want a demo account instead.');
  process.exit(2);
}
const acct = await nodemailer.createTestAccount();
const lines = [
  '',
  '# DEMO SMTP: a throwaway Ethereal account (fake SMTP, NOTHING is delivered). Read messages at https://ethereal.email/login',
  '# with SMTP_USER / SMTP_PASS. Created by tests/e2e/smtp-demo-account.ts. Replace with a real provider before real users.',
  `SMTP_HOST=${acct.smtp.host}`,
  `SMTP_PORT=${acct.smtp.port}`,
  `SMTP_USER=${acct.user}`,
  `SMTP_PASS=${acct.pass}`,
  `MAIL_FROM="SoundWave <${acct.user}>"`,
  '',
];
appendFileSync(envFile, (current && !current.endsWith('\n') ? '\n' : '') + lines.join('\n'));
console.log(`Created a demo SMTP account (${acct.smtp.host}:${acct.smtp.port}, login ${acct.user}) and added it to backend/.env.`);
console.log('Messages sent with it are never delivered; read them at https://ethereal.email/login (the login and password are in backend/.env).');
