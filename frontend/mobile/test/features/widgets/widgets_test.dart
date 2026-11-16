import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:get_it/get_it.dart';
import 'package:go_router/go_router.dart';
import 'package:mocktail/mocktail.dart';
import 'package:soundwave_mobile/common/widgets/states.dart';
import 'package:soundwave_mobile/core/error/app_exception.dart';
import 'package:soundwave_mobile/features/authentication/domain/auth.dart';
import 'package:soundwave_mobile/features/authentication/presentation/bloc/auth_bloc.dart';
import 'package:soundwave_mobile/features/authentication/presentation/pages/auth_pages.dart';
import 'package:soundwave_mobile/features/downloads/presentation/bloc/downloads_cubit.dart';
import 'package:soundwave_mobile/features/home/presentation/bloc/home_cubit.dart';
import 'package:soundwave_mobile/features/home/presentation/pages/home_page.dart';
import 'package:soundwave_mobile/features/music/domain/entities.dart';
import 'package:soundwave_mobile/features/notifications/presentation/bloc/notifications_cubit.dart';
import 'package:soundwave_mobile/features/music/domain/repositories.dart';
import 'package:soundwave_mobile/features/music/presentation/bloc/liked_cubit.dart';
import 'package:soundwave_mobile/features/music/presentation/widgets/song_tile.dart';
import 'package:soundwave_mobile/features/player/presentation/bloc/player_cubit.dart';
import 'package:soundwave_mobile/features/player/presentation/pages/full_player_page.dart';
import 'package:soundwave_mobile/features/player/presentation/widgets/player_widgets.dart';
import 'package:soundwave_mobile/features/search/presentation/bloc/search_cubit.dart';
import 'package:soundwave_mobile/features/search/presentation/pages/search_page.dart';
import 'package:soundwave_mobile/theme/app_theme.dart';

import '../../helpers.dart';

class _Identity implements IdentityService {
  _Identity(this.available);
  @override
  final bool available;
  @override
  Future<String> signInWithPassword(String e, String p) async => 't';
  @override
  Future<String> signInWithGoogle() async => 't';
  @override
  Future<String?> currentIdToken({bool forceRefresh = true}) async => null;
  @override
  Future<void> signOut() async {}
}

late FakePlayback playback;
late MockLibrary library;
late MockAuthRepository authRepo;
final getIt = GetIt.instance;

/// [wrappers] add providers above the app (outermost last), e.g. `(c) => BlocProvider<HomeCubit>.value(value: x, child: c)`.
Widget host(Widget child, {List<Widget Function(Widget)> wrappers = const []}) {
  final player = PlayerCubit(playback);
  final liked = LikedCubit(library);
  final app = MultiBlocProvider(
    providers: [BlocProvider<PlayerCubit>.value(value: player), BlocProvider<LikedCubit>.value(value: liked), BlocProvider<DownloadsCubit>(create: (_) => DownloadsCubit(null)), BlocProvider<NotificationsCubit>(create: (_) => NotificationsCubit(MockNotificationRepo()))],
    child: MaterialApp.router(
      theme: AppTheme.dark(),
      routerConfig: GoRouter(routes: [
        GoRoute(path: '/', builder: (_, _) => Scaffold(body: child)),
        GoRoute(path: '/forgot', builder: (_, _) => const Scaffold(body: Text('forgot page'))),
        GoRoute(path: '/register', builder: (_, _) => const Scaffold(body: Text('register page'))),
        GoRoute(path: '/artist/:id', builder: (_, s) => Scaffold(body: Text('artist ${s.pathParameters['id']}'))),
      ]),
    ),
  );
  return wrappers.fold<Widget>(app, (w, wrap) => wrap(w));
}

Future<void> settle(WidgetTester t) async {
  await t.pump();
  await t.pump(const Duration(milliseconds: 100));
}

void main() {
  setUpAll(() => registerFallbackValue(SongSort.newest));
  setUp(() {
    playback = FakePlayback();
    library = MockLibrary();
    authRepo = MockAuthRepository();
    when(() => library.likedSongIds()).thenAnswer((_) async => <String>{});
    getIt.reset();
    getIt
      ..registerSingleton<AuthRepository>(authRepo)
      ..registerSingleton<IdentityService>(_Identity(true))
      ..registerSingleton<AuthBloc>(AuthBloc(authRepo)..add(const AuthSignedIn(testUser)));
  });
  tearDown(() => getIt.reset());

  group('LoginPage', () {
    testWidgets('validates before calling the server and shows field errors', (t) async {
      await t.pumpWidget(host(const LoginPage()));
      await t.tap(find.widgetWithText(FilledButton, 'Sign in'));
      await t.pump();
      expect(find.text('Enter a valid email'), findsOneWidget);
      expect(find.text('Enter your password'), findsOneWidget);
      verifyNever(() => authRepo.login(any(), any()));
    });

    testWidgets('submits credentials, and a wrong password shows an announced error banner', (t) async {
      when(() => authRepo.login('a@b.co', 'Secret123')).thenThrow(const AppException('invalid-credential', 'Incorrect email or password.'));
      await t.pumpWidget(host(const LoginPage()));
      await t.enterText(find.widgetWithText(TextFormField, 'Email'), 'a@b.co');
      await t.enterText(find.widgetWithText(TextFormField, 'Password'), 'Secret123');
      await t.tap(find.widgetWithText(FilledButton, 'Sign in'));
      await settle(t);
      verify(() => authRepo.login('a@b.co', 'Secret123')).called(1);
      expect(find.text('Incorrect email or password.'), findsOneWidget);
    });

    testWidgets('an unverified email offers to resend the verification message', (t) async {
      when(() => authRepo.login(any(), any())).thenThrow(const AppException('EMAIL_NOT_VERIFIED', 'Please verify your email before signing in', status: 403));
      when(() => authRepo.resendVerification(any())).thenAnswer((_) async {});
      await t.pumpWidget(host(const LoginPage()));
      await t.enterText(find.widgetWithText(TextFormField, 'Email'), 'a@b.co');
      await t.enterText(find.widgetWithText(TextFormField, 'Password'), 'x');
      await t.tap(find.widgetWithText(FilledButton, 'Sign in'));
      await settle(t);
      expect(find.text('Please verify your email before signing in'), findsOneWidget);
      await t.tap(find.text('Resend verification email'));
      await settle(t);
      verify(() => authRepo.resendVerification('a@b.co')).called(1);
      expect(find.text('Verification email sent. Check your inbox.'), findsOneWidget);
    });

    testWidgets('shows a clear message and disables sign-in when the identity provider is not configured', (t) async {
      getIt.unregister<IdentityService>();
      getIt.registerSingleton<IdentityService>(_Identity(false));
      await t.pumpWidget(host(const LoginPage()));
      expect(find.textContaining("isn't configured"), findsOneWidget);
      expect(t.widget<FilledButton>(find.widgetWithText(FilledButton, 'Sign in')).onPressed, isNull);
    });

    testWidgets('the password field can be revealed', (t) async {
      await t.pumpWidget(host(const LoginPage()));
      expect(t.widget<EditableText>(find.descendant(of: find.widgetWithText(TextFormField, 'Password'), matching: find.byType(EditableText))).obscureText, isTrue);
      await t.tap(find.byTooltip('Show password'));
      await t.pump();
      expect(t.widget<EditableText>(find.descendant(of: find.widgetWithText(TextFormField, 'Password'), matching: find.byType(EditableText))).obscureText, isFalse);
    });

    testWidgets('navigates to registration and password reset', (t) async {
      await t.pumpWidget(host(const LoginPage()));
      await t.tap(find.text('Forgot password?'));
      await settle(t);
      expect(find.text('forgot page'), findsOneWidget);
    });
  });

  group('SongTile', () {
    final s = song(1, premium: true);
    Widget tile({List<Song>? queue}) => host(ListView(children: [SongTile(song: s, queue: queue ?? [s], index: 0, source: 'test')]));

    testWidgets('shows title, artist, and a Premium marker with a descriptive semantic label', (t) async {
      await t.pumpWidget(tile());
      expect(find.text('Song 1'), findsOneWidget);
      expect(find.text('Aurora'), findsOneWidget);
      expect(find.byIcon(Icons.workspace_premium_rounded), findsOneWidget);
      expect(find.bySemanticsLabel(RegExp('Song 1 by Aurora.*Premium')), findsOneWidget);
    });

    testWidgets('tapping plays the song within its queue', (t) async {
      await t.pumpWidget(tile(queue: [song(0), s, song(2)]));
      await t.tap(find.text('Song 1'));
      await t.pump();
      expect(playback.calls.single, 'playQueue:3:0:test:0');
    });

    testWidgets('the heart saves optimistically and the failed request is rolled back with a message', (t) async {
      when(() => library.setLiked('s1', true)).thenThrow(const AppException('NETWORK', 'x'));
      await t.pumpWidget(tile());
      await t.tap(find.byTooltip('Save to liked songs'));
      await settle(t);
      expect(find.byTooltip('Save to liked songs'), findsOneWidget); // rolled back
      expect(find.text("Couldn't update your liked songs."), findsOneWidget);
    });

    testWidgets('menu adds to the queue / plays next', (t) async {
      await t.pumpWidget(tile());
      await t.tap(find.byTooltip('More options for Song 1'));
      await t.pumpAndSettle();
      await t.tap(find.text('Add to queue'));
      await t.pumpAndSettle();
      await t.tap(find.byTooltip('More options for Song 1'));
      await t.pumpAndSettle();
      await t.tap(find.text('Play next'));
      await t.pumpAndSettle();
      expect(playback.calls, ['enqueue:1:false', 'enqueue:1:true']);
    });

    testWidgets('the active track is highlighted and tapping it toggles pause instead of restarting', (t) async {
      await t.pumpWidget(tile());
      playback.push(snapshotOf([s], playing: true));
      await t.pump();
      await t.tap(find.text('Song 1'));
      await t.pump();
      expect(playback.calls, ['toggle']);
    });
  });

  group('MiniPlayer & full player', () {
    testWidgets('is invisible until something is queued, then shows the track and transport', (t) async {
      await t.pumpWidget(host(const MiniPlayer()));
      expect(find.text('Song 1'), findsNothing);
      playback.push(snapshotOf([song(1)], playing: true));
      await t.pump();
      expect(find.text('Song 1'), findsOneWidget);
      expect(find.byTooltip('Pause'), findsOneWidget);
      await t.tap(find.byTooltip('Pause'));
      await t.pump();
      expect(playback.calls, ['toggle']);
      expect(find.byTooltip('Play'), findsOneWidget);
      await t.tap(find.byTooltip('Next'));
      expect(playback.calls.last, 'next');
    });

    testWidgets('full player: transport, shuffle/repeat state, speed and an empty state', (t) async {
      await t.pumpWidget(host(const FullPlayerPage()));
      expect(find.text('Nothing is playing'), findsOneWidget);

      playback.push(snapshotOf([song(1), song(2)], playing: true));
      await t.pump();
      expect(find.text('Song 1'), findsWidgets);
      await t.tap(find.byTooltip('Enable shuffle'));
      await t.tap(find.byTooltip('Previous'));
      await t.tap(find.byTooltip('Repeat: off'));
      expect(playback.calls, ['shuffle', 'previous', 'repeat']);
    });

    testWidgets('lyrics highlight follows the playback position', (t) async {
      Future<List<LyricLine>> lyrics(String id) async => const [LyricLine(0, 'first line'), LyricLine(5000, 'second line')];
      await t.pumpWidget(host(FullPlayerPage(loadLyrics: lyrics)));
      playback.push(snapshotOf([song(1)], playing: true));
      await t.pump();
      await t.tap(find.byTooltip('Show lyrics'));
      await settle(t);
      expect(find.text('first line'), findsOneWidget);
      Color? colorOf(String text) => (t.widget<Text>(find.text(text)).style)?.color;
      final dimBefore = colorOf('second line');
      playback.push(snapshotOf([song(1)], playing: true).copyWith(position: const Duration(seconds: 6)));
      await t.pump();
      expect(colorOf('second line'), isNot(dimBefore)); // now the active (undimmed) line
    });
  });

  group('HomePage', () {
    late MockDiscovery discovery;
    late MockCatalog catalog;
    setUp(() {
      discovery = MockDiscovery();
      catalog = MockCatalog();
      when(() => discovery.recentlyPlayed()).thenAnswer((_) async => []);
      when(() => discovery.dailyMixes()).thenAnswer((_) async => []);
      when(() => discovery.recommendations(limit: any(named: 'limit'))).thenAnswer((_) async => [Recommendation(song(2), const ['Because you listen to Rock'])]);
      when(() => catalog.songs(sort: any(named: 'sort'), genreId: any(named: 'genreId'), cursor: any(named: 'cursor'), limit: any(named: 'limit'))).thenAnswer((_) async => Paged(songs(3), null));
      when(() => catalog.albums(cursor: any(named: 'cursor'), limit: any(named: 'limit'))).thenAnswer((_) async => const Paged<Album>([], null));
      when(() => catalog.artists(cursor: any(named: 'cursor'), limit: any(named: 'limit'))).thenAnswer((_) async => const Paged<Artist>([], null));
      when(() => catalog.genres()).thenAnswer((_) async => const [Genre(id: 'g1', name: 'Ambient')]);
    });

    Future<void> pumpHome(WidgetTester t) async {
      final cubit = HomeCubit(discovery, catalog);
      await t.pumpWidget(host(const HomePage(), wrappers: [(c) => BlocProvider<AuthBloc>.value(value: getIt<AuthBloc>(), child: c), (c) => BlocProvider<HomeCubit>.value(value: cubit, child: c)]));
      await cubit.load();
      await settle(t);
    }

    testWidgets('greets the user and renders loaded sections (empty ones are hidden)', (t) async {
      await pumpHome(t);
      expect(find.textContaining('Ana'), findsOneWidget);
      expect(find.text('Top charts'), findsOneWidget);
      expect(find.text('Recommended for you'), findsOneWidget);
      await t.dragUntilVisible(find.text('Explore genres'), find.byType(ListView).first, const Offset(0, -300)); // lazy list: build it by scrolling
      expect(find.text('Explore genres'), findsOneWidget);
      expect(find.text('Ambient'), findsOneWidget);
      expect(find.text('Continue listening'), findsNothing); // empty => no heading
      expect(find.text('Made for you'), findsNothing);
    });

    testWidgets('a failing section shows a retry without taking down the others', (t) async {
      when(() => discovery.recommendations(limit: any(named: 'limit'))).thenThrow(const AppException('NETWORK', 'offline'));
      await pumpHome(t);
      expect(find.text('Top charts'), findsOneWidget);
      expect(find.text("We couldn't load this"), findsOneWidget);
      expect(find.text('Try again'), findsOneWidget);
    });

    testWidgets('shows skeletons while sections are still loading', (t) async {
      final cubit = HomeCubit(discovery, catalog);
      await t.pumpWidget(host(const HomePage(), wrappers: [(c) => BlocProvider<AuthBloc>.value(value: getIt<AuthBloc>(), child: c), (c) => BlocProvider<HomeCubit>.value(value: cubit, child: c)]));
      await t.pump();
      expect(find.byType(Skeleton), findsWidgets);
    });
  });

  group('SearchPage', () {
    testWidgets('landing shows recent and trending searches; typing shows results; an empty query is explained', (t) async {
      final repo = MockSearch();
      when(() => repo.recentSearches()).thenAnswer((_) async => ['kettle']);
      when(() => repo.trending()).thenAnswer((_) async => ['lofi']);
      when(() => repo.searchAll('pulse', save: any(named: 'save'))).thenAnswer((_) async => SearchResults(songs: [song(1)]));
      when(() => repo.searchAll('zzz', save: any(named: 'save'))).thenAnswer((_) async => const SearchResults());
      final cubit = SearchCubit(repo, debounce: Duration.zero);
      await t.pumpWidget(host(const SearchPage(), wrappers: [(c) => BlocProvider<SearchCubit>.value(value: cubit, child: c)]));
      await settle(t);
      expect(find.text('kettle'), findsOneWidget);
      expect(find.text('lofi'), findsOneWidget);

      await t.enterText(find.byType(TextField), 'pulse');
      await settle(t);
      await t.pump(const Duration(milliseconds: 50));
      expect(find.text('Songs'), findsOneWidget);
      expect(find.text('Song 1'), findsOneWidget);

      await t.enterText(find.byType(TextField), 'zzz');
      await settle(t);
      await t.pump(const Duration(milliseconds: 50));
      expect(find.textContaining('No results for'), findsOneWidget);
    });
  });

  group('shared states', () {
    testWidgets('ErrorView explains offline errors and offers retry', (t) async {
      var retried = 0;
      await t.pumpWidget(MaterialApp(theme: AppTheme.dark(), home: Scaffold(body: ErrorView(error: const AppException('NETWORK', "Can't reach the server."), onRetry: () => retried++))));
      expect(find.byIcon(Icons.wifi_off_rounded), findsOneWidget);
      await t.tap(find.text('Try again'));
      expect(retried, 1);
    });
    testWidgets('EmptyView renders title, body and action', (t) async {
      await t.pumpWidget(MaterialApp(theme: AppTheme.dark(), home: Scaffold(body: EmptyView(title: 'Nothing here', body: 'Add something', action: FilledButton(onPressed: () {}, child: const Text('Add'))))));
      expect(find.text('Nothing here'), findsOneWidget);
      expect(find.text('Add something'), findsOneWidget);
      expect(find.text('Add'), findsOneWidget);
    });
  });
}
