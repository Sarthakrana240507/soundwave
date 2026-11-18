# syntax=docker/dockerfile:1
#
# SoundWave API. Multi-stage: build with dev dependencies, ship only the compiled output and production dependencies,
# run as an unprivileged user. Build context is ./backend.
#
#   docker build -t soundwave-api ./backend
#
# Verified in CI (see .github/workflows/ci.yml): the image builds, starts in production against a real MongoDB, reports ready, runs as non-root and exits 0 on SIGTERM.

FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM node:24-alpine AS runtime
ENV NODE_ENV=production \
    PORT=4000 \
    STORAGE_DIR=/data/storage
WORKDIR /app
# Uploaded audio lives here; mount a volume on /data/storage or it is lost with the container.
RUN addgroup -S app && adduser -S app -G app \
    && mkdir -p /data/storage && chown -R app:app /data
COPY --from=build --chown=app:app /app/node_modules ./node_modules
COPY --from=build --chown=app:app /app/dist ./dist
COPY --chown=app:app package.json ./
USER app
EXPOSE 4000
# Liveness only (process is serving). Readiness, which also checks MongoDB/Redis, is /api/v1/health/ready.
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/api/v1/health/live" >/dev/null || exit 1
# `exec` form so SIGTERM reaches node and the graceful-shutdown handler runs.
CMD ["node", "dist/server.js"]
