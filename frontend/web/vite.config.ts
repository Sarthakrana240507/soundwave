import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  server: {
    port: 5173,
    // Same-origin API in dev: the SameSite=Strict refresh cookie then behaves exactly as in production behind a rewrite.
    proxy: {
      '/api': { target: process.env.VITE_PROXY_TARGET ?? 'http://localhost:4000', changeOrigin: false },
      '/socket.io': { target: process.env.VITE_PROXY_TARGET ?? 'http://localhost:4000', ws: true },
      // E2E harness helpers (only exist on the test backend)
      '/__e2e': { target: process.env.VITE_PROXY_TARGET ?? 'http://localhost:4000' },
    },
  },
  build: { sourcemap: true, chunkSizeWarningLimit: 700 },
  test: { environment: 'jsdom', globals: true, setupFiles: ['src/test/setup.ts'], css: false, exclude: ['e2e/**', 'e2e-csp/**', 'e2e-live/**', 'node_modules/**'] },
});
