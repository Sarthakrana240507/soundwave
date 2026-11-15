import 'package:flutter/foundation.dart';

/// Build-time configuration (`--dart-define=KEY=value`). Nothing secret lives here: Firebase web/mobile keys are
/// public identifiers, and every privileged decision is made by the backend.
class Env {
  Env._();

  /// API origin. Android emulators reach the host machine at 10.0.2.2.
  static const String _api = String.fromEnvironment('API_BASE_URL');
  static String get apiBaseUrl {
    if (_api.isNotEmpty) return _api;
    if (kIsWeb) return 'http://localhost:4000';
    return defaultTargetPlatform == TargetPlatform.android ? 'http://10.0.2.2:4000' : 'http://localhost:4000';
  }

  static String get apiUrl => '$apiBaseUrl/api/v1';

  static const String firebaseApiKey = String.fromEnvironment('FIREBASE_API_KEY');
  static const String firebaseAppId = String.fromEnvironment('FIREBASE_APP_ID');
  static const String firebaseProjectId = String.fromEnvironment('FIREBASE_PROJECT_ID');
  static const String firebaseMessagingSenderId = String.fromEnvironment('FIREBASE_MESSAGING_SENDER_ID');
  static const String googleServerClientId = String.fromEnvironment('GOOGLE_SERVER_CLIENT_ID');

  static bool get firebaseConfigured => firebaseApiKey.isNotEmpty && firebaseAppId.isNotEmpty && firebaseProjectId.isNotEmpty;

  /// Test-harness identity provider (talks to the E2E backend). A `const` flag so it is tree-shaken from real builds.
  static const bool e2e = bool.fromEnvironment('SW_E2E');
}
