import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:get_it/get_it.dart';
import 'package:go_router/go_router.dart';
import 'package:soundwave_mobile/features/downloads/presentation/bloc/downloads_cubit.dart';
import 'package:soundwave_mobile/features/music/presentation/bloc/liked_cubit.dart';
import 'package:soundwave_mobile/features/player/presentation/bloc/player_cubit.dart';
import 'package:soundwave_mobile/features/playlist/domain/playlist.dart';
import 'package:soundwave_mobile/features/playlist/presentation/bloc/playlist_cubits.dart';
import 'package:soundwave_mobile/features/playlist/presentation/pages/playlist_page.dart';
import 'package:soundwave_mobile/features/playlist/presentation/pages/playlists_view.dart';
import 'package:soundwave_mobile/theme/app_theme.dart';

import '../../helpers.dart';
import 'playlist_test.dart' show FakeServer;

final getIt = GetIt.instance;

Future<void> pump(WidgetTester t, Widget page, FakeServer server) async {
  getIt.registerSingleton<PlaylistRepository>(server);
  final library = MockLibrary();
  await t.pumpWidget(MultiBlocProvider(
    providers: [
      BlocProvider(create: (_) => PlayerCubit(FakePlayback())),
      BlocProvider(create: (_) => LikedCubit(library)),
      BlocProvider(create: (_) => DownloadsCubit(null)),
      BlocProvider(create: (_) => PlaylistsCubit(server)..load()),
    ],
    child: MaterialApp.router(
      theme: AppTheme.dark(),
      routerConfig: GoRouter(routes: [
        GoRoute(path: '/', builder: (_, _) => page),
        GoRoute(path: '/playlist/:id', builder: (_, s) => Scaffold(body: Text('opened ${s.pathParameters['id']}'))),
      ]),
    ),
  ));
  await t.pumpAndSettle();
}

void main() {
  tearDown(() => getIt.reset());

  testWidgets('an owner can reorder and manage the playlist', (t) async {
    await pump(t, const PlaylistPage(id: 'p1'), FakeServer(songs(3)));
    expect(find.text('Mix'), findsOneWidget);
    expect(find.textContaining('3 songs'), findsOneWidget);
    expect(find.byIcon(Icons.drag_handle_rounded), findsNWidgets(3));
    await t.tap(find.byTooltip('Playlist options'));
    await t.pumpAndSettle();
    expect(find.text('Edit details'), findsOneWidget);
    expect(find.text('Delete playlist'), findsOneWidget);
    expect(find.text('Version history'), findsOneWidget);
  });

  testWidgets('a public viewer sees a read-only playlist they can follow or copy', (t) async {
    await pump(t, const PlaylistPage(id: 'p1'), FakeServer(songs(2), role: PlaylistRole.pub));
    expect(find.byIcon(Icons.drag_handle_rounded), findsNothing);
    expect(find.byTooltip('Follow playlist'), findsOneWidget);
    await t.tap(find.byTooltip('Playlist options'));
    await t.pumpAndSettle();
    expect(find.text('Make a copy'), findsOneWidget);
    expect(find.text('Edit details'), findsNothing);
    expect(find.text('Delete playlist'), findsNothing);
  });

  testWidgets('an empty playlist explains how to fill it', (t) async {
    await pump(t, const PlaylistPage(id: 'p1'), FakeServer(const []));
    expect(find.text('This playlist is empty'), findsOneWidget);
  });

  testWidgets('every song menu offers "Add to playlist"', (t) async {
    await pump(t, const PlaylistPage(id: 'p1'), FakeServer(songs(1), role: PlaylistRole.pub));
    await t.tap(find.byTooltip('More options for Song 1'));
    await t.pumpAndSettle();
    expect(find.text('Add to playlist'), findsOneWidget);
  });

  testWidgets('the playlists tab lists playlists and opens one', (t) async {
    await pump(t, const Scaffold(body: PlaylistsView()), FakeServer(songs(2)));
    expect(find.text('New playlist'), findsOneWidget);
    await t.tap(find.text('Mix'));
    await t.pumpAndSettle();
    expect(find.text('opened p1'), findsOneWidget);
  });

  testWidgets('create-playlist form validates the name before calling the server', (t) async {
    final server = FakeServer(const []);
    await pump(t, const Scaffold(body: PlaylistsView()), server);
    await t.tap(find.text('New playlist'));
    await t.pumpAndSettle();
    await t.tap(find.text('Create'));
    await t.pumpAndSettle();
    expect(find.text('Give your playlist a name.'), findsOneWidget);
    expect(server.log, isEmpty);
  });
}
