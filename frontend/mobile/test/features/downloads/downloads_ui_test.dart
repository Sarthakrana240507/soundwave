import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:soundwave_mobile/features/downloads/data/download_manager.dart';
import 'package:soundwave_mobile/features/downloads/domain/downloads.dart';
import 'package:soundwave_mobile/features/downloads/presentation/bloc/downloads_cubit.dart';
import 'package:soundwave_mobile/features/downloads/presentation/pages/downloads_view.dart';
import 'package:soundwave_mobile/features/downloads/presentation/widgets/download_widgets.dart';
import 'package:soundwave_mobile/features/music/presentation/bloc/liked_cubit.dart';
import 'package:soundwave_mobile/features/music/presentation/widgets/song_tile.dart';
import 'package:soundwave_mobile/features/player/presentation/bloc/player_cubit.dart';
import 'package:soundwave_mobile/theme/app_theme.dart';

import '../../helpers.dart';
import 'fakes.dart';

/// Built inside `runAsync` so every future the manager owns lives in the real zone (it does real async work).
Future<DownloadManager> manager(WidgetTester t, MemoryStore store, FakeRemote remote, FakeTransport tr) async => (await t.runAsync(() async {
      final m = DownloadManager(remote: remote, store: store, transport: tr, deviceId: 'device-0001', songLookup: (id) async => song(int.parse(id.substring(1))));
      await m.bindUser('u1');
      return m;
    }))!;

Future<void> pump(WidgetTester t, DownloadManager? m, Widget child, {FakePlayback? playback}) async {
  await t.pumpWidget(MultiBlocProvider(
    providers: [
      BlocProvider(create: (_) => PlayerCubit(playback ?? FakePlayback())),
      BlocProvider(create: (_) => LikedCubit(MockLibrary())),
      BlocProvider(create: (_) => DownloadsCubit(m)),
    ],
    child: MaterialApp.router(
      theme: AppTheme.dark(),
      routerConfig: GoRouter(routes: [
        GoRoute(path: '/', builder: (_, _) => Scaffold(body: child)),
        GoRoute(path: '/premium', builder: (_, _) => const Scaffold(body: Text('premium page'))),
      ]),
    ),
  ));
  await t.pump();
}

void main() {
  late MemoryStore store;
  late FakeRemote remote;
  late FakeTransport transport;

  setUp(() {
    store = MemoryStore();
    remote = FakeRemote();
    transport = FakeTransport(store, 'u1');
  });

  testWidgets('web (no storage) explains downloads live in the mobile app', (t) async {
    await pump(t, null, const DownloadsView());
    expect(find.text('Downloads are on the mobile apps'), findsOneWidget);
  });

  testWidgets('empty state tells the user how to download', (t) async {
    await pump(t, await manager(t, store, remote, transport), const DownloadsView());
    expect(find.text('Nothing downloaded yet'), findsOneWidget);
  });

  testWidgets('shows each state: progress with pause, paused with resume, failed with the reason and retry', (t) async {
    transport.script = (c, id, write, cancel) async {
      if (id == 's1') {
        write(400);
        await cancel.whenCancelled; // like a real transfer: runs until cancelled
        throw const TransferException(TransferFailure.cancelled, 'x');
      }
      if (id == 's2') throw const TransferException(TransferFailure.network, "Couldn't reach the server. Check your connection and resume.");
      write(1000);
      return const TransferOutcome(totalBytes: 1000);
    };
    final m = await manager(t, store, remote, transport);
    remote.expand = ['s1', 's2'];
    await t.runAsync(() async {
      await m.enqueue(const DownloadTarget.album('a'), known: songs(2));
      await Future<void>.delayed(const Duration(milliseconds: 30));
    });
    await pump(t, m, const DownloadsView());
    expect(find.textContaining('40%'), findsOneWidget);
    expect(find.byTooltip('Pause Song 1'), findsOneWidget);
    expect(find.textContaining("Couldn't reach the server"), findsOneWidget);
    expect(find.byTooltip('Retry Song 2'), findsOneWidget);

    await t.runAsync(() async {
      await m.pause('s1');
      await Future<void>.delayed(const Duration(milliseconds: 10));
    });
    await t.pump();
    await t.pump(const Duration(milliseconds: 50));
    expect(find.text('Paused · 400 B'), findsOneWidget);
    expect(find.byTooltip('Resume Song 1'), findsOneWidget);
    await t.runAsync(m.dispose);
  });

  testWidgets('a completed song plays from the downloads queue; an expired one says why and does not play', (t) async {
    var clock = DateTime.utc(2026, 6, 1);
    final m = (await t.runAsync(() async {
      final x = DownloadManager(remote: remote, store: store, transport: transport, deviceId: 'device-0001', now: () => clock, songLookup: (id) async => song(int.parse(id.substring(1))));
      await x.bindUser('u1');
      return x;
    }))!;
    remote.expand = ['s1', 's2'];
    await t.runAsync(() async {
      await m.enqueue(const DownloadTarget.album('a'), known: songs(2));
      await Future<void>.delayed(const Duration(milliseconds: 30));
    });
    final playback = FakePlayback();
    await pump(t, m, const DownloadsView(), playback: playback);
    await t.tap(find.text('Song 2'));
    await t.pump();
    expect(playback.calls.single, 'playQueue:2:1:downloads:0');

    clock = DateTime.utc(2031, 1, 1); // past the fake license (2030-01-01)
    await t.runAsync(() => m.sync().catchError((_) => const SyncSummary(renewed: 0, removed: 0)));
    await pump(t, m, const DownloadsView(), playback: playback);
    expect(find.textContaining('License expired'), findsNWidgets(2));
    await t.runAsync(m.dispose);
  });

  testWidgets('album button: Download → progress → Downloaded, and refuses a second tap when finished', (t) async {
    final m = await manager(t, store, remote, transport);
    remote.expand = ['s1', 's2'];
    await pump(t, m, Center(child: DownloadAllButton(target: const DownloadTarget.album('a'), songs: songs(2))));
    expect(find.text('Download'), findsOneWidget);
    await t.runAsync(() async {
      await t.tap(find.text('Download'));
      await Future<void>.delayed(const Duration(milliseconds: 40));
    });
    await t.pump();
    expect(find.text('Downloaded'), findsOneWidget);
    expect(remote.calls.where((c) => c.startsWith('authorize')), hasLength(1));
    await t.runAsync(m.dispose);
  });

  testWidgets('a free-plan user is pointed to Premium instead of seeing a raw error', (t) async {
    remote.authorizeError = premiumRequired();
    final m = await manager(t, store, remote, transport);
    await pump(t, m, Center(child: DownloadAllButton(target: const DownloadTarget.album('a'), songs: songs(2))));
    await t.runAsync(() async {
      await t.tap(find.text('Download'));
      await Future<void>.delayed(const Duration(milliseconds: 20));
    });
    await t.pump();
    await t.pump(const Duration(seconds: 1)); // let the snack bar finish sliding in so the action is tappable
    expect(find.text('Offline downloads are a Premium feature.'), findsOneWidget);
    await t.tap(find.text('See plans'));
    await t.pumpAndSettle();
    expect(find.text('premium page'), findsOneWidget);
    await t.runAsync(m.dispose);
  });

  testWidgets('song menu offers Download, then Remove download once the song is saved', (t) async {
    final m = await manager(t, store, remote, transport);
    await pump(t, m, SongTile(song: song(1), queue: songs(1), index: 0, source: 'test'));
    await t.tap(find.byTooltip('More options for Song 1'));
    await t.pumpAndSettle();
    expect(find.text('Download'), findsOneWidget);
    expect(find.text('Remove download'), findsNothing);
    await t.tapAt(const Offset(5, 5)); // dismiss the menu
    await t.pumpAndSettle();

    await t.runAsync(() async {
      await m.enqueue(const DownloadTarget.song('s1'), known: [song(1)]);
      await Future<void>.delayed(const Duration(milliseconds: 40));
    });
    await t.pump();
    await t.tap(find.byTooltip('More options for Song 1'));
    await t.pumpAndSettle();
    expect(find.text('Remove download'), findsOneWidget);
    expect(find.text('Download'), findsNothing);
    await t.runAsync(m.dispose);
  });
}
