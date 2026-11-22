import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The Content-Security-Policy that nginx sends, read straight from docker/nginx-spa.conf.template so the browser tests run under the
 * exact shipped text. `authDomain` fills ${CSP_AUTH_DOMAIN}; ${CSP_CONNECT_EXTRA} is empty, as in the image's default.
 */
export function shippedCsp(authDomain = 'localhost') {
  const conf = readFileSync(join(import.meta.dirname, 'nginx-spa.conf.template'), 'utf8');
  const m = /add_header Content-Security-Policy "([^"]+)" always;/.exec(conf);
  if (!m) throw new Error('No Content-Security-Policy found in nginx-spa.conf.template');
  return m[1].replace('${CSP_AUTH_DOMAIN}', authDomain).replace('${CSP_CONNECT_EXTRA}', '').replace(/\s*;/g, ';').replace(/\s+/g, ' ').trim();
}
