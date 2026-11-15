# Firebase Setup

SoundWave uses Firebase Authentication, Storage, Cloud Messaging, and Analytics.

1. Create a Firebase project.
2. Enable Email/Password Authentication.
3. Create a Web app and copy its config into `frontend-web/.env`.
4. Enable Cloud Messaging and create a Web Push certificate. Put the VAPID key in `VITE_FIREBASE_VAPID_KEY`.
5. Enable Firebase Storage and use Storage URLs for song audio, covers, artist images, and playlist covers.
6. Generate a service account JSON from Project Settings > Service Accounts.
7. Save it as `backend/config/firebase-service-account.json`. Do not commit that file.
8. Set `FIREBASE_STORAGE_BUCKET` in `backend/.env`.

The web app stores the listener's FCM token through `POST /api/users/fcm-token`. Admin notifications are sent through Firebase Admin when the backend has a valid service account.
