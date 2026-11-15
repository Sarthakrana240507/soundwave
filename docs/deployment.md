# Deployment Guide

## Backend

1. Set environment variables from `backend/.env.example`.
2. Add `backend/config/firebase-service-account.json` securely through your host's secret file support.
3. Run:

```bash
cd backend
npm install
npm start
```

Deployable targets include Render, Railway, Fly.io, or a VM running Node.js 20+.

## React Web

1. Set variables from `frontend-web/.env.example`.
2. Build:

```bash
cd frontend-web
npm install
npm run build
```

Deploy `frontend-web/dist` to Vercel, Netlify, Firebase Hosting, or any static host. Set `VITE_API_URL` to the deployed backend URL.

## Mobile

The Flutter app remains the mobile client shell and should use the same backend URL and Firebase project. Add platform Firebase files with FlutterFire before release builds.
