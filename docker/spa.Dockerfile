# syntax=docker/dockerfile:1
#
# One image recipe for both React apps. Build context is the repository root.
#
#   docker build -f docker/spa.Dockerfile --build-arg APP=web   --build-arg VITE_API_URL=https://api.example.com -t soundwave-web .
#   docker build -f docker/spa.Dockerfile --build-arg APP=admin --build-arg VITE_API_URL=https://api.example.com -t soundwave-admin .
#
# The VITE_* values are compiled into the JavaScript and are PUBLIC (Firebase web config is a public identifier). Never pass a
# secret as a build arg. VITE_E2E is deliberately not exposed, so the test-only identity provider cannot reach a real build.
#
# Verified in CI: both apps build, and the nginx image serves the SPA fallback and proxies /api to the API (.github/workflows/ci.yml).

ARG APP=web

FROM node:24-alpine AS build
ARG APP
ARG VITE_API_URL
ARG VITE_FIREBASE_API_KEY
ARG VITE_FIREBASE_AUTH_DOMAIN
ARG VITE_FIREBASE_PROJECT_ID
ARG VITE_FIREBASE_APP_ID
ENV VITE_API_URL=$VITE_API_URL \
    VITE_FIREBASE_API_KEY=$VITE_FIREBASE_API_KEY \
    VITE_FIREBASE_AUTH_DOMAIN=$VITE_FIREBASE_AUTH_DOMAIN \
    VITE_FIREBASE_PROJECT_ID=$VITE_FIREBASE_PROJECT_ID \
    VITE_FIREBASE_APP_ID=$VITE_FIREBASE_APP_ID
WORKDIR /app
COPY frontend/${APP}/package.json frontend/${APP}/package-lock.json ./
RUN npm ci
COPY frontend/${APP}/ ./
RUN npm run build

FROM nginxinc/nginx-unprivileged:1.27-alpine AS runtime
ARG VITE_FIREBASE_AUTH_DOMAIN=localhost
# Templates in /etc/nginx/templates are rendered into conf.d at start-up with the container's environment variables.
# CSP_AUTH_DOMAIN (the Firebase auth domain, which Google sign-in frames) defaults to the one compiled into the app.
ENV API_UPSTREAM=api:4000 \
    CSP_AUTH_DOMAIN=${VITE_FIREBASE_AUTH_DOMAIN} \
    CSP_CONNECT_EXTRA=
COPY docker/nginx-spa.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --retries=3 CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null || exit 1
