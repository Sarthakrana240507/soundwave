import '../features/notifications/presentation/pages/notifications_page.dart';
import '../features/settings/presentation/pages/settings_page.dart';
import '../features/social/presentation/pages/friends_page.dart';
import '../features/social/presentation/pages/profile_page.dart';
import '../features/rooms/presentation/pages/room_page.dart';
import '../features/rooms/presentation/pages/rooms_page.dart';
import '../features/playlist/presentation/pages/playlist_page.dart';
import 'dart:async';

import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import '../common/widgets/states.dart';
import '../core/di/injection.dart';
import '../core/network/api_client.dart';
import '../features/album/presentation/pages/detail_pages.dart';
import '../features/authentication/presentation/bloc/auth_bloc.dart';
import '../features/authentication/presentation/pages/auth_pages.dart';
import '../features/home/presentation/pages/home_page.dart';
import '../features/library/presentation/pages/library_page.dart';
import '../features/music/domain/entities.dart';
import '../features/player/presentation/pages/full_player_page.dart';
import '../features/player/presentation/widgets/player_widgets.dart';
import '../features/profile/presentation/pages/account_pages.dart';
import '../features/search/presentation/pages/search_page.dart';

/// Re-evaluates routing redirects whenever the auth state changes.
class _AuthRefresh extends ChangeNotifier {
  _AuthRefresh(Stream<AuthState> stream) {
    _sub = stream.listen((_) => notifyListeners());
  }
  late final StreamSubscription<AuthState> _sub;
  @override
  void dispose() {
    _sub.cancel();
    super.dispose();
  }
}

const _publicPaths = {'/login', '/register', '/forgot', '/verify'};

/// Pure redirect rule (unit-tested): where should [location] go for this auth state?
String? authRedirect(AuthStatus status, String location) {
  final isPublic = _publicPaths.contains(location);
  switch (status) {
    case AuthStatus.unknown:
      return location == '/splash' ? null : '/splash';
    case AuthStatus.unauthenticated:
      return isPublic ? null : '/login';
    case AuthStatus.authenticated:
      return (isPublic || location == '/splash') ? '/home' : null;
  }
}

GoRouter buildRouter(AuthBloc auth) => GoRouter(
      initialLocation: '/splash',
      refreshListenable: _AuthRefresh(auth.stream),
      redirect: (context, state) => authRedirect(auth.state.status, state.uri.path),
      routes: [
        GoRoute(path: '/splash', builder: (_, _) => const Scaffold(body: Center(child: CircularProgressIndicator()))),
        GoRoute(path: '/login', builder: (_, _) => const LoginPage()),
        GoRoute(path: '/register', builder: (_, _) => const RegisterPage()),
        GoRoute(path: '/forgot', builder: (_, _) => const ForgotPasswordPage()),
        GoRoute(path: '/verify', builder: (_, _) => const VerifyEmailPage()),
        StatefulShellRoute.indexedStack(
          builder: (context, state, shell) => _Shell(shell: shell),
          branches: [
            StatefulShellBranch(routes: [GoRoute(path: '/home', builder: (_, _) => const HomePage())]),
            StatefulShellBranch(routes: [GoRoute(path: '/search', builder: (_, _) => const SearchPage())]),
            StatefulShellBranch(routes: [GoRoute(path: '/library', builder: (_, _) => const LibraryPage())]),
            StatefulShellBranch(routes: [GoRoute(path: '/rooms', builder: (_, _) => const RoomsPage())]),
            StatefulShellBranch(routes: [GoRoute(path: '/premium', builder: (_, _) => const PremiumPage())]),
          ],
        ),
        GoRoute(path: '/friends', builder: (_, _) => const FriendsPage()),
        GoRoute(path: '/user/:id', builder: (_, s) => ProfilePage(userId: s.pathParameters['id']!)),
        GoRoute(path: '/notifications', builder: (_, _) => const NotificationsPage()),
        GoRoute(path: '/settings', builder: (_, _) => const SettingsPage()),
        GoRoute(path: '/room/:code', builder: (_, s) => RoomPage(code: s.pathParameters['code']!.toUpperCase())),
        GoRoute(path: '/playlist/:id', builder: (_, s) => PlaylistPage(id: s.pathParameters['id']!)),
        GoRoute(path: '/album/:id', builder: (_, s) => AlbumPage(id: s.pathParameters['id']!)),
        GoRoute(path: '/artist/:id', builder: (_, s) => ArtistPage(id: s.pathParameters['id']!)),
        GoRoute(path: '/genre/:id', builder: (_, s) => GenrePage(id: s.pathParameters['id']!, name: s.uri.queryParameters['name'] ?? 'Genre')),
        GoRoute(
          path: '/player',
          pageBuilder: (_, _) => CustomTransitionPage(
            child: FullPlayerPage(loadLyrics: (id) async => ((await getIt<ApiClient>().get<Map<String, dynamic>>('/songs/$id')).data['lyrics'] as List? ?? const []).map((l) => LyricLine((l['timeMs'] as num).toInt(), l['text'] as String)).toList()),
            transitionsBuilder: (_, a, _, child) => SlideTransition(position: Tween(begin: const Offset(0, 1), end: Offset.zero).animate(CurvedAnimation(parent: a, curve: Curves.easeOutCubic)), child: child),
          ),
        ),
      ],
      errorBuilder: (_, s) => Scaffold(body: ErrorView(error: Exception('Page not found: ${s.uri}'))),
    );

class _Shell extends StatelessWidget {
  const _Shell({required this.shell});
  final StatefulNavigationShell shell;

  @override
  Widget build(BuildContext context) => Scaffold(
        body: shell,
        bottomNavigationBar: Column(mainAxisSize: MainAxisSize.min, children: [
          const MiniPlayer(),
          NavigationBar(
            selectedIndex: shell.currentIndex,
            onDestinationSelected: (i) => shell.goBranch(i, initialLocation: i == shell.currentIndex),
            destinations: const [
              NavigationDestination(icon: Icon(Icons.home_outlined), selectedIcon: Icon(Icons.home_rounded), label: 'Home'),
              NavigationDestination(icon: Icon(Icons.search_rounded), selectedIcon: Icon(Icons.search_rounded), label: 'Search'),
              NavigationDestination(icon: Icon(Icons.library_music_outlined), selectedIcon: Icon(Icons.library_music_rounded), label: 'Your Library'),
              NavigationDestination(icon: Icon(Icons.headphones_outlined), selectedIcon: Icon(Icons.headphones_rounded), label: 'Rooms'),
              NavigationDestination(icon: Icon(Icons.workspace_premium_outlined), selectedIcon: Icon(Icons.workspace_premium_rounded), label: 'Premium'),
            ],
          ),
        ]),
      );
}
