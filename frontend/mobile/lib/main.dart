import 'package:audio_service/audio_service.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/material.dart';
import 'package:flutter/semantics.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'app.dart';
import 'config/env.dart';
import 'core/di/injection.dart';
import 'core/network/api_client.dart';
import 'core/network/token_store.dart';
import 'features/downloads/data/download_manager.dart';
import 'features/music/data/repositories_impl.dart';
import 'features/player/data/audio_handler.dart';
import 'features/player/data/queue_persistence.dart';
import 'features/player/domain/playback.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  // Browser tests read the accessibility tree; build it up front instead of waiting for a screen reader to ask.
  // `Env.e2e` is a compile-time constant, so this is removed from real builds.
  if (Env.e2e) SemanticsBinding.instance.ensureSemantics();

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
    builder: () => SoundWaveAudioHandler(catalog: CatalogRepositoryImpl(api), history: HistoryRepositoryImpl(api), persistence: QueuePersistence(prefs),
      local: LazyMediaResolver(() => getIt.isRegistered<DownloadManager>() ? getIt<DownloadManager>() : null),
    ),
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
