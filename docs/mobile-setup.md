# Flutter Mobile Setup

The mobile app uses the same Firebase project and backend as the React web app.

1. Install Flutter stable and run `flutter doctor`.
2. From `frontend-mobile`, run:

```bash
flutter pub get
flutter analyze
```

3. Configure Firebase for Android and iOS:

```bash
dart pub global activate flutterfire_cli
flutterfire configure
```

4. Ensure Email/Password Authentication and Cloud Messaging are enabled in Firebase.
5. For Android emulator local backend access, the app uses `http://10.0.2.2:5001`.
6. For a physical device or production build, update `ApiService(baseUrl: ...)` to your deployed backend URL.

Mobile currently supports Firebase email auth, MongoDB profile sync, backend-driven home/search, playback, play history recording, download records, notification token registration, and a profile/downloads library.
