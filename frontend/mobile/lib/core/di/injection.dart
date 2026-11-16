import '../../features/playlist/data/playlist_repository_impl.dart';
import '../../features/billing/data/billing_repository_impl.dart';
import '../../features/billing/domain/billing.dart';
import '../../features/notifications/data/firebase_push_service.dart';
import '../../features/notifications/data/notification_repository_impl.dart';
import '../../features/notifications/domain/notifications.dart';
import '../../features/rooms/data/room_gateway_impl.dart';
import '../../features/settings/data/account_repository_impl.dart';
import '../../features/settings/domain/account.dart';
import '../../features/social/data/social_repository_impl.dart';
import '../../features/social/domain/social.dart';
import '../../features/rooms/domain/rooms.dart';
import '../../features/playlist/domain/playlist.dart';
import 'package:flutter/foundation.dart';
import 'dart:io';

import 'package:get_it/get_it.dart';
import 'package:path_provider/path_provider.dart';
import 'package:uuid/uuid.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../config/env.dart';
import '../../features/authentication/data/auth_repository_impl.dart';
import '../../features/authentication/data/identity_services.dart';
import '../../features/authentication/domain/auth.dart';
import '../../features/authentication/presentation/bloc/auth_bloc.dart';
import '../../features/downloads/data/dio_transport.dart';
import '../../features/downloads/data/download_manager.dart';
import '../../features/downloads/data/download_remote_impl.dart';
import '../../features/downloads/data/file_store.dart';
import '../../features/music/data/repositories_impl.dart';
import '../../features/music/domain/repositories.dart';
import '../../features/player/data/audio_handler.dart';
import '../../features/player/data/queue_persistence.dart';
import '../../features/player/domain/playback.dart';
import '../network/api_client.dart';
import '../network/token_store.dart';

final getIt = GetIt.instance;

/// Composition root. Everything above the data layer depends on interfaces registered here, so tests can swap them.
Future<void> configureDependencies({required SoundWaveAudioHandler? audioHandler, required bool firebaseReady}) async {
  final prefs = await SharedPreferences.getInstance();
  getIt
    ..registerSingleton<SharedPreferences>(prefs)
    ..registerSingleton<TokenStore>(SecureTokenStore())
    ..registerSingleton<ApiClient>(ApiClient(getIt<TokenStore>()))
    ..registerSingleton<IdentityService>(
      Env.e2e ? HarnessIdentityService(Env.apiBaseUrl) : (firebaseReady ? FirebaseIdentityService(configured: true) : UnavailableIdentityService()),
    )
    ..registerSingleton<AuthRepository>(AuthRepositoryImpl(getIt(), getIt(), getIt(), prefs))
    ..registerSingleton<CatalogRepository>(CatalogRepositoryImpl(getIt()))
    ..registerSingleton<DiscoveryRepository>(DiscoveryRepositoryImpl(getIt()))
    ..registerSingleton<SearchRepository>(SearchRepositoryImpl(getIt()))
    ..registerSingleton<LibraryRepository>(LibraryRepositoryImpl(getIt()))
    ..registerSingleton<HistoryRepository>(HistoryRepositoryImpl(getIt()))
    ..registerSingleton<PlaylistRepository>(PlaylistRepositoryImpl(getIt()))
    ..registerSingleton<RoomGateway>(RoomGatewayImpl(getIt(), getIt()))
    ..registerSingleton<BillingRepository>(BillingRepositoryImpl(getIt()))
    ..registerSingleton<UrlOpener>(const SystemUrlOpener())
    ..registerSingleton<SocialRepository>(SocialRepositoryImpl(getIt()))
    ..registerSingleton<NotificationRepository>(NotificationRepositoryImpl(getIt()))
    ..registerSingleton<AccountRepository>(AccountRepositoryImpl(getIt()))
    ..registerSingleton<QueuePersistence>(QueuePersistence(prefs));

  // One id per install: identifies this device for download quotas and push registration.
  var deviceId = prefs.getString('deviceId');
  if (deviceId == null) {
    deviceId = const Uuid().v4();
    await prefs.setString('deviceId', deviceId);
  }

  // Offline copies need a private directory; browsers have none, so the feature is simply absent on web.
  if (!kIsWeb) {
    final docs = await getApplicationDocumentsDirectory();
    getIt.registerSingleton<DownloadManager>(DownloadManager(
      remote: DownloadRemoteImpl(getIt()),
      store: FileDownloadStore(Directory('${docs.path}/downloads')),
      transport: DioDownloadTransport(),
      songLookup: (id) => getIt<CatalogRepository>().song(id),
      deviceId: deviceId,
    ));
  }

  // Push needs a real Firebase project; without one we say so instead of pretending.
  getIt.registerSingleton<PushService>(
    kIsWeb
        ? const NoPushService('Push notifications are available in the mobile apps.')
        : !firebaseReady
            ? const NoPushService('Push notifications need a Firebase project, which this build was not configured with.')
            : FirebasePushService(
                repo: getIt<NotificationRepository>(), deviceId: deviceId, platform: defaultTargetPlatform == TargetPlatform.iOS ? 'ios' : 'android', deviceName: 'SoundWave app'),
  );

  if (audioHandler != null) getIt.registerSingleton<PlaybackController>(audioHandler);

  final auth = AuthBloc(getIt<AuthRepository>(), onSignedOut: () {
    if (getIt.isRegistered<PlaybackController>()) getIt<PlaybackController>().stopAndClear();
  });
  getIt.registerSingleton<AuthBloc>(auth);
  getIt<ApiClient>().onSessionExpired = () => auth.add(const AuthSessionExpired());
  if (kDebugMode) debugPrint('API: ${Env.apiUrl}');
}
