import { loadEnv, mergeConfig } from 'vite';
import { shippedCsp } from '../../docker/csp.mjs';
import base from './vite.config';

/**
 * Serves the PRODUCTION build the way the nginx image does: same-origin API/WebSocket proxy and the shipped Content-Security-Policy
 * (read from docker/nginx-spa.conf.template). Used only by `npm run e2e:csp`.
 */
const target = process.env.VITE_PROXY_TARGET ?? 'http://localhost:4000';
const authDomain = loadEnv('production', import.meta.dirname, 'VITE_').VITE_FIREBASE_AUTH_DOMAIN || undefined; // from .env when present (live runs)
export default mergeConfig(base, {
  preview: {
    port: 4173,
    strictPort: true,
    headers: { 'Content-Security-Policy': shippedCsp(authDomain) },
    proxy: { '/api': { target }, '/socket.io': { target, ws: true }, '/__e2e': { target } },
  },
});
