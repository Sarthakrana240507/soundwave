# SoundWave

"Your Personalized Music Streaming Experience"

SoundWave is a full-stack music streaming platform with a shared Node/Express API, MongoDB persistence, Firebase Authentication, Firebase Cloud Messaging, Firebase Analytics hooks, a React web client, and a Flutter mobile shell.

## Architecture

- **Frontend (Web)**: React.js, Tailwind CSS, React Router, Axios
- **Frontend (Mobile)**: Flutter, Dart
- **Backend**: Node.js, Express.js
- **Database**: MongoDB Atlas, Mongoose
- **Firebase Services**: Authentication, Storage, Cloud Messaging, Analytics

## Current Phase Coverage

- Phase 10 Recommendations: generated from MongoDB listening history, liked songs, favorite genres, recent plays, popularity, and plays.
- Phase 11 Offline Downloads: per-user/per-device download records with delete support.
- Phase 12 Notifications: database notifications, read state, FCM token registration, admin send endpoint, and web push permission flow.
- Phase 13 Admin Panel: catalog upload forms for songs, artists, albums, user list, and analytics metrics.
- Phase 14 Analytics: event tracking and admin dashboard aggregation.
- Phase 15 Testing: backend syntax check and React production build scripts.
- Phase 16 Deployment: Firebase, MongoDB, and deployment docs under `docs/`.

## Project Structure

```text
soundwave/
├── frontend-web/    # React web application
├── frontend-mobile/ # Flutter mobile application shell
├── backend/         # Node.js/Express backend
├── database/        # MongoDB notes and scripts
└── docs/            # Setup and deployment docs
```

## Setup

```bash
npm run install-all
```

Copy `backend/.env.example` to `backend/.env` and `frontend-web/.env.example` to `frontend-web/.env`, then fill in Firebase and MongoDB values.

## Run Locally

```bash
npm run dev
```

## Verification

```bash
cd backend && npm test
cd frontend-web && npm run build
```

See `docs/firebase-setup.md`, `docs/mongodb-setup.md`, and `docs/deployment.md` for production setup.

For Flutter setup, see `docs/mobile-setup.md`.
