import nodemailer from 'nodemailer';
import { env, isProd } from '../config/env.js';
import { demoMailer } from '../demo/mailDemo.js';
import { logger } from '../utils/logger.js';

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface Mailer {
  /** false when no transport is configured (callers can mark work as skipped instead of retrying forever). */
  isConfigured?(): boolean;
  /** Resolves true only if the message was actually handed to a transport. */
  send(mail: Mail): Promise<boolean>;
}

class SmtpMailer implements Mailer {
  private transport = env.SMTP_HOST
    ? nodemailer.createTransport({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        secure: env.SMTP_PORT === 465, // 465 = TLS from the first byte; 587 = STARTTLS, required below
        requireTLS: env.SMTP_PORT !== 465 && env.SMTP_PORT !== 25, // never send the password over an unencrypted connection
        auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
        connectionTimeout: 10_000, // a dead mail server must not hang a sign-up request
        greetingTimeout: 10_000,
        socketTimeout: 20_000,
      })
    : null;

  isConfigured() {
    return this.transport !== null;
  }

  async send(mail: Mail): Promise<boolean> {
    if (!this.transport) {
      logger.warn({ to: mail.to, subject: mail.subject }, 'SMTP not configured; email NOT sent');
      if (!isProd) logger.info({ body: mail.text }, 'dev email body (not sent)');
      return false;
    }
    try {
      await this.transport.sendMail({ from: env.MAIL_FROM, ...mail });
      return true;
    } catch (err) {
      logger.error({ err, to: mail.to }, 'Email delivery failed');
      return false;
    }
  }
}

// MAIL_DEMO (development only; refused in production by the config) swaps the SMTP transport for an in-memory inbox page.
let mailer: Mailer = env.MAIL_DEMO === 'true' && !isProd ? demoMailer : new SmtpMailer();
export const getMailer = () => mailer;
export const setMailer = (m: Mailer) => {
  mailer = m;
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const wrap = (title: string, intro: string, link: string, cta: string) => ({
  html: `<div style="font-family:system-ui,sans-serif;max-width:480px"><h2>${esc(title)}</h2><p>${esc(intro)}</p><p><a href="${esc(link)}">${esc(cta)}</a></p><p style="color:#666;font-size:12px">If you didn't request this, you can ignore this email.</p></div>`,
  text: `${title}\n\n${intro}\n${link}\n`,
});

export const templates = {
  verification: (to: string, name: string, link: string): Mail => ({
    to,
    subject: 'Verify your SoundWave email',
    ...wrap(`Welcome, ${name}`, 'Confirm your email address to start listening.', link, 'Verify email'),
  }),
  passwordReset: (to: string, link: string): Mail => ({
    to,
    subject: 'Reset your SoundWave password',
    ...wrap('Reset your password', 'Use the link below to choose a new password. It expires soon.', link, 'Reset password'),
  }),
  welcome: (to: string, name: string): Mail => ({
    to,
    subject: 'Welcome to SoundWave',
    ...wrap(`You're in, ${name}`, 'Your email is verified. Discover something new today.', env.APP_WEB_URL, 'Open SoundWave'),
  }),
  securityAlert: (to: string, what: string): Mail => ({
    to,
    subject: 'SoundWave security alert',
    ...wrap('Security alert', what, `${env.APP_WEB_URL}/settings/sessions`, 'Review your sessions'),
  }),
};
