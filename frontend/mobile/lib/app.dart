import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'config/router.dart';
import 'core/di/injection.dart';
import 'features/authentication/presentation/bloc/auth_bloc.dart';
import 'features/downloads/data/download_manager.dart';
import 'features/downloads/presentation/bloc/downloads_cubit.dart';
import 'features/home/presentation/bloc/home_cubit.dart';
import 'features/notifications/domain/notifications.dart';
import 'features/notifications/presentation/bloc/notifications_cubit.dart';
import 'features/music/domain/repositories.dart';
import 'features/music/presentation/bloc/liked_cubit.dart';
import 'features/player/domain/playback.dart';
import 'features/rooms/domain/rooms.dart';
import 'features/playlist/domain/playlist.dart';
import 'features/playlist/presentation/bloc/playlist_cubits.dart';
import 'features/player/presentation/bloc/player_cubit.dart';
import 'features/search/presentation/bloc/search_cubit.dart';
import 'theme/app_theme.dart';

class SoundWaveApp extends StatefulWidget {
  const SoundWaveApp({super.key});
  @override
  State<SoundWaveApp> createState() => _SoundWaveAppState();
}

class _SoundWaveAppState extends State<SoundWaveApp> {
  late final AuthBloc _auth = getIt<AuthBloc>()..add(const AuthStarted());
  late final GoRouter _router = buildRouter(_auth);
  final _messenger = GlobalKey<ScaffoldMessengerState>();

  StreamSubscription<void>? _pushMsgs;
  StreamSubscription<String>? _pushOpens;

  /// Push events: a message while open refreshes the badge; a tap opens the matching screen.
  /// Routes come from [routeForNotification], which only ever yields known in-app paths.
  void _wirePush(NotificationsCubit notifications) {
    final push = getIt<PushService>();
    _pushMsgs ??= push.messages.listen((_) => notifications.refreshUnread());
    _pushOpens ??= push.openedRoutes.listen(_router.go);
  }

  /// If the user turned push on earlier, make sure this install's token is still registered for the account that just signed in.
  Future<void> _resumePush(NotificationsCubit notifications) async {
    final push = getIt<PushService>();
    if (!push.available) return;
    _wirePush(notifications); // the cubit is passed in: this State sits ABOVE the providers, so it cannot look them up itself
    try {
      if ((await SharedPreferences.getInstance()).getBool('push.enabled') ?? false) await push.enable();
      final launch = await push.launchRoute();
      if (launch != null) _router.go(launch);
    } catch (_) {/* push is best-effort */}
  }

  @override
  void dispose() {
    _pushMsgs?.cancel();
    _pushOpens?.cancel();
    super.dispose();
  }

  /// Offline copies belong to one account. Bind them to whoever is signed in, then renew licenses if we're online.
  void _bindDownloads(String? userId) {
    if (!getIt.isRegistered<DownloadManager>()) return;
    final m = getIt<DownloadManager>();
    m.bindUser(userId).then((_) {
      if (userId != null) m.sync().then((_) {}, onError: (_) {}); // offline is fine: copies keep playing until their license lapses
    });
  }

  @override
  Widget build(BuildContext context) => MultiBlocProvider(
        providers: [
          BlocProvider.value(value: _auth),
          BlocProvider(create: (_) => PlayerCubit(getIt<PlaybackController>())),
          BlocProvider(create: (_) => LikedCubit(getIt<LibraryRepository>())),
          BlocProvider(create: (_) => DownloadsCubit(getIt.isRegistered<DownloadManager>() ? getIt<DownloadManager>() : null)),
          BlocProvider(create: (_) => NotificationsCubit(getIt<NotificationRepository>())),
          BlocProvider(create: (_) => PlaylistsCubit(getIt<PlaylistRepository>())),
          BlocProvider(create: (_) => HomeCubit(getIt(), getIt())),
          BlocProvider(create: (_) => SearchCubit(getIt<SearchRepository>())),
        ],
        // Per-user data is (re)loaded when a user signs in, and dropped when they sign out.
        child: BlocListener<AuthBloc, AuthState>(
          listenWhen: (a, b) => a.status != b.status || a.user?.id != b.user?.id,
          listener: (context, s) {
            // A message addressed to the previous account ("Offline downloads are a Premium feature", errors) must not greet the next one.
            _messenger.currentState?.clearSnackBars();
            if (s.status == AuthStatus.authenticated) {
              context.read<LikedCubit>().load();
              context.read<PlaylistsCubit>().load();
              context.read<HomeCubit>().load();
              _bindDownloads(s.user?.id);
              context.read<NotificationsCubit>().startPolling();
              _resumePush(context.read<NotificationsCubit>());
            } else if (s.status == AuthStatus.unauthenticated) {
              context.read<LikedCubit>().clear();
              _bindDownloads(null);
              context.read<NotificationsCubit>().clear();
              if (getIt.isRegistered<RoomGateway>()) getIt<RoomGateway>().disconnect(); // the socket's token is no longer valid
            }
          },
          child: Builder(
            builder: (context) => StreamBuilder<String>(
              stream: context.read<PlayerCubit>().errors,
              builder: (context, snap) {
                if (snap.hasData) WidgetsBinding.instance.addPostFrameCallback((_) => _messenger.currentState?..hideCurrentSnackBar()..showSnackBar(SnackBar(content: Text(snap.data!), backgroundColor: Theme.of(context).colorScheme.error)));
                return MaterialApp.router(
                  title: 'SoundWave',
                  debugShowCheckedModeBanner: false,
                  scaffoldMessengerKey: _messenger,
                  theme: AppTheme.light(),
                  darkTheme: AppTheme.dark(),
                  themeMode: ThemeMode.system,
                  routerConfig: _router,
                );
              },
            ),
          ),
        ),
      );
}
