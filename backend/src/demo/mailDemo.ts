import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import type { Mail, Mailer } from '../services/mailer.service.js';

/**
 * DEMO INBOX. With MAIL_DEMO=true the API does not send email: it keeps the messages in memory and shows them at /__demo/mail, so the
 * verification and password-reset links can be clicked without an SMTP account. Development only (the config refuses it in
 * production): the page lists EVERYONE's outgoing email, including password-reset links, with no login, so never expose it.
 * Messages are lost on restart; at most 200 are kept.
 */
interface Stored extends Mail { id: string; at: number }
const MAX = 200;
const inbox: Stored[] = [];

export const demoMailer: Mailer = {
  isConfigured: () => true,
  async send(mail: Mail) {
    inbox.unshift({ ...mail, id: randomBytes(6).toString('hex'), at: Date.now() });
    inbox.length = Math.min(inbox.length, MAX);
    return true;
  },
};
export const demoInbox = () => inbox;
export const clearDemoInbox = () => { inbox.length = 0; };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
/** Escape first, then turn http(s) URLs into links: nothing from the message body can inject markup. */
const linkify = (text: string) => esc(text).replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}" rel="noopener noreferrer">${u}</a>`);
const PATH = '/__demo/mail';
const page = (title: string, inner: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{font:16px/1.5 system-ui,sans-serif;margin:0;background:#f4f4f8;color:#14141f}main{max-width:640px;margin:0 auto;padding:16px}
.demo{background:#fff3cd;border:2px solid #e0a800;color:#533f03;border-radius:12px;padding:12px 14px;font-weight:600;margin:12px 0}
.card{background:#fff;border-radius:16px;padding:16px 20px;box-shadow:0 2px 12px #0001;margin:10px 0}a{color:#5b3df5}small{color:#55556e}pre{white-space:pre-wrap;word-break:break-word;font:inherit}</style></head><body><main>
<div class="demo">DEMO INBOX: email is not sent. Messages shown here are kept in memory by the development server. Never expose this page.</div>${inner}</main></body></html>`;

export function mailDemoRouter(): Router {
  const r = Router();
  // Same minimal policy as the demo payment pages: no scripts, same-origin only (and no upgrade-insecure-requests over http).
  r.use((_req, res, next) => {
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'");
    next();
  });
  r.get('/', (_req, res) => {
    const rows = inbox.map((m) => `<div class="card"><a href="${PATH}/${esc(m.id)}"><b>${esc(m.subject)}</b></a><br><small>to ${esc(m.to)} &middot; ${esc(new Date(m.at).toLocaleString('en-GB'))}</small></div>`).join('');
    res.send(page('Demo inbox', `<h2>Inbox (${inbox.length})</h2>${rows || '<div class="card">No email yet. Register or use "forgot password", then reload.</div>'}`));
  });
  r.get('/:id', (req, res) => {
    const m = inbox.find((x) => x.id === req.params.id);
    if (!m) return res.status(404).send(page('Not found', '<div class="card">No such message (the demo inbox is cleared when the server restarts).</div>'));
    res.send(page(m.subject, `<p><a href="${PATH}">&larr; Inbox</a></p><div class="card"><h2>${esc(m.subject)}</h2><small>to ${esc(m.to)}</small><pre>${linkify(m.text)}</pre></div>`));
  });
  return r;
}
