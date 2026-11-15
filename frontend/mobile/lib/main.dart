import 'package:audio_service/audio_service.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'app.dart';
import 'config/env.dart';
import 'core/di/injection.dart';
import 'core/network/api_client.dart';
import 'core/network/token_store.dart';
import 'features/music/data/repositories_impl.dart';
import 'features/player/data/audio_handler.dart';
import 'features/player/data/queue_persistence.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();

  var firebaseReady = false;
  if (Env.firebaseConfigured && !Env.e2e) {
    try {
      await Firebase.initializeApp(
        options: FirebaseOptions(apiKey: Env.firebaseApiKey, appId: Env.firebaseAppId, projectId: Env.firebaseProjectId, messagingSenderId: Env.firebaseMessagingSenderId),
      );
      firebaseReady = true;
    } catch (e) {
      debugPrint('Firebase init failed: $e');
    }
  }

  // The audio handler needs the same API client/repositories that DI will register, so build them once here and reuse.
  final prefs = await SharedPreferences.getInstance();
  final api = ApiClient(SecureTokenStore());
  final handler = await AudioService.init(
    builder: () => SoundWaveAudioHandler(catalog: CatalogRepositoryImpl(api), history: HistoryRepositoryImpl(api), persistence: QueuePersistence(prefs)),
    config: const AudioServiceConfig(
      androidNotificationChannelId: 'app.soundwave.playback',
      androidNotificationChannelName: 'SoundWave playback',
      androidNotificationOngoing: true,
      androidStopForegroundOnPause: true,
    ),
  );
  await handler.start();

  await configureDependencies(audioHandler: handler, firebaseReady: firebaseReady);
  runApp(const SoundWaveApp());
}
