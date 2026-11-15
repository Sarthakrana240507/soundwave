import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:get_it/get_it.dart';
import 'package:go_router/go_router.dart';
import 'package:soundwave_mobile/core/error/app_exception.dart';
import 'package:soundwave_mobile/features/player/presentation/bloc/player_cubit.dart';
import 'package:soundwave_mobile/features/rooms/domain/rooms.dart';
import 'package:soundwave_mobile/features/rooms/presentation/bloc/room_cubit.dart';
import 'package:soundwave_mobile/features/rooms/presentation/pages/room_page.dart';
import 'package:soundwave_mobile/features/rooms/presentation/pages/rooms_page.dart';
import 'package:soundwave_mobile/theme/app_theme.dart';

import '../../helpers.dart';
import 'room_fakes.dart';

final getIt = GetIt.instance;

class _GatewayWithRooms extends FakeGateway {
  _GatewayWithRooms(this.rooms);
  final List<RoomBrief> rooms;
  Object? createError;
  @override
  Future<List<RoomBrief>> mine() async => rooms;
  @override
  Future<RoomSnapshot> create(String name) async {
    if (createError != null) throw createError!;
    return snap(code: 'NEW234');
  }
}

Future<RoomCubit> mountRoom(WidgetTester t, FakeGateway gw, {String me = 'u1', bool connected = true}) async {
  t.view.physicalSize = const Size(800, 2600); // tall enough that the whole (lazy) list is built
  t.view.devicePixelRatio = 1;
  addTearDown(t.view.reset);
  final player = FakePlayback();
  gw.connected = connected;
  final cubit = RoomCubit(gateway: gw, playback: player, code: 'ABC234', meId: me, tickEvery: null);
  await t.pumpWidget(MultiBlocProvider(
    providers: [BlocProvider(create: (_) => PlayerCubit(player)), BlocProvider<RoomCubit>.value(value: cubit)],
    child: MaterialApp.router(
      theme: AppTheme.dark(),
      routerConfig: GoRouter(routes: [GoRoute(path: '/', builder: (_, _) => const RoomView())]),
    ),
  ));
  await cubit.start();
  await t.pump();
  await t.pump(const Duration(milliseconds: 50));
  return cubit;
}

RoomSnapshot withQueue() => snap(queue: const [
      RoomQueueItem(index: 0, song: songB, addedBy: 'host1'),
      RoomQueueItem(index: 1, song: RoomSong(id: 'sC', title: 'Gamma', artist: 'Aurora', durationSec: 150), addedBy: 'u1'),
    ]);

void main() {
  tearDown(() => getIt.reset());

  group('RoomView', () {
    testWidgets('host: sees playback controls and can remove any queued song', (t) async {
      final gw = FakeGateway()..joinResult = withQueue();
      await mountRoom(t, gw, me: 'host1');
      expect(find.text('Alpha'), findsOneWidget);
      expect(find.byTooltip('Pause for everyone'), findsOneWidget);
      expect(find.byTooltip('Next song for everyone'), findsOneWidget);
      expect(find.byTooltip('Remove Beta from queue'), findsOneWidget);
      expect(find.byTooltip('Remove Gamma from queue'), findsOneWidget);
      expect(find.byTooltip('Room options'), findsOneWidget);
      expect(find.text('Hosted by Hana'), findsOneWidget);
    });

    testWidgets('listener: no transport controls, a clear explanation, and can remove only their own song', (t) async {
      final gw = FakeGateway()..joinResult = withQueue();
      await mountRoom(t, gw, me: 'u1');
      expect(find.byTooltip('Pause for everyone'), findsNothing);
      expect(find.byTooltip('Next song for everyone'), findsNothing);
      expect(find.byTooltip('Room options'), findsNothing);
      expect(find.textContaining('The host controls playback'), findsOneWidget);
      expect(find.text('Playing in sync'), findsOneWidget);
      expect(find.byTooltip('Remove Beta from queue'), findsNothing, reason: 'added by the host');
      expect(find.byTooltip('Remove Gamma from queue'), findsOneWidget);
      final slider = t.widget<Slider>(find.byType(Slider));
      expect(slider.onChanged, isNull, reason: 'listeners cannot scrub the shared track');
    });

    testWidgets('host pressing pause sends a control to the server', (t) async {
      final gw = FakeGateway()..joinResult = snap();
      await mountRoom(t, gw, me: 'host1');
      await t.tap(find.byTooltip('Pause for everyone'));
      await t.pump();
      expect(gw.calls, contains('control:RoomPause'));
    });

    testWidgets('a paused room shows Play to the host and "Paused by the host" to listeners', (t) async {
      final gw = FakeGateway()..joinResult = snap(playback: pb(playing: false));
      await mountRoom(t, gw, me: 'host1');
      expect(find.byTooltip('Play for everyone'), findsOneWidget);
      await t.pumpWidget(const SizedBox());
      final gw2 = FakeGateway()..joinResult = snap(playback: pb(playing: false));
      await mountRoom(t, gw2, me: 'u1');
      expect(find.text('Paused by the host'), findsOneWidget);
    });

    testWidgets('an empty room invites the host to add songs; a listener sees the empty queue message', (t) async {
      final gw = FakeGateway()..joinResult = snap(playback: pb(song: null, playing: false));
      await mountRoom(t, gw, me: 'u1');
      expect(find.text('Nothing playing yet'), findsOneWidget);
      expect(find.textContaining('queue is empty'), findsOneWidget);
    });

    testWidgets('participants show who is here, who is the host, and dim those who dropped', (t) async {
      final gw = FakeGateway()..joinResult = snap();
      await mountRoom(t, gw);
      expect(find.text('Hana · host'), findsOneWidget);
      expect(find.text('Ana'), findsOneWidget);
      expect(find.text('Listening (2)'), findsOneWidget);
      gw.pushParticipants(const [RoomParticipant(userId: 'host1', displayName: 'Hana', role: 'host', online: true), RoomParticipant(userId: 'u1', displayName: 'Ana', role: 'participant', online: false)]);
      await t.pump();
      await t.pump(const Duration(milliseconds: 20));
      expect(find.text('Listening (1)'), findsOneWidget);
    });

    testWidgets('losing the connection shows a banner, and it goes away when we are back', (t) async {
      final gw = FakeGateway()..joinResult = snap();
      await mountRoom(t, gw);
      gw.setConnected(false);
      await t.pump();
      await t.pump(const Duration(milliseconds: 20));
      expect(find.text('Connection lost. Reconnecting…'), findsOneWidget);
      gw.setConnected(true);
      await t.pump();
      await t.pump(const Duration(milliseconds: 50));
      expect(find.text('Connection lost. Reconnecting…'), findsNothing);
    });

    for (final c in [('NOT_FOUND', 'Room not found'), ('ROOM_CLOSED', 'This room has ended'), ('ROOM_FULL', 'This room is full')]) {
      testWidgets('${c.$1} shows "${c.$2}" with a way back', (t) async {
        final gw = FakeGateway()..joinError = AppException(c.$1, 'server text');
        await mountRoom(t, gw);
        expect(find.text(c.$2), findsOneWidget);
        expect(find.text('Back to rooms'), findsOneWidget);
      });
    }

    testWidgets('an unexpected join error shows the server message', (t) async {
      final gw = FakeGateway()..joinError = const AppException('X', 'Something odd happened');
      await mountRoom(t, gw);
      expect(find.text("Couldn't join the room"), findsOneWidget);
      expect(find.text('Something odd happened'), findsOneWidget);
    });

    testWidgets('when the host ends the room, listeners are told', (t) async {
      final gw = FakeGateway()..joinResult = snap();
      await mountRoom(t, gw);
      gw.pushClosed('ABC234');
      await t.pump();
      await t.pump(const Duration(milliseconds: 20));
      expect(find.text('The host ended this room'), findsOneWidget);
    });

    testWidgets('leaving tells the server and stops the music', (t) async {
      final gw = FakeGateway()..joinResult = snap();
      await mountRoom(t, gw, me: 'u1');
      await t.tap(find.byTooltip('Leave room'));
      await t.pump();
      await t.pump(const Duration(milliseconds: 20));
      expect(gw.calls, contains('leave:ABC234'));
    });

    testWidgets('a host is asked before leaving, and can stay', (t) async {
      final gw = FakeGateway()..joinResult = snap();
      await mountRoom(t, gw, me: 'host1');
      await t.tap(find.byTooltip('Leave room'));
      await t.pumpAndSettle();
      expect(find.text('Leave your room?'), findsOneWidget);
      await t.tap(find.text('Stay'));
      await t.pumpAndSettle();
      expect(gw.calls.where((c) => c.startsWith('leave')), isEmpty);
    });
  });

  group('RoomsPage', () {
    Future<_GatewayWithRooms> mountList(WidgetTester t, {List<RoomBrief> rooms = const []}) async {
      final gw = _GatewayWithRooms(rooms);
      getIt.registerSingleton<RoomGateway>(gw);
      await t.pumpWidget(MaterialApp.router(
        theme: AppTheme.dark(),
        routerConfig: GoRouter(routes: [
          GoRoute(path: '/', builder: (_, _) => const RoomsPage()),
          GoRoute(path: '/room/:code', builder: (_, s) => Scaffold(body: Text('in room ${s.pathParameters['code']}'))),
          GoRoute(path: '/premium', builder: (_, _) => const Scaffold(body: Text('premium page'))),
        ]),
      ));
      await t.pumpAndSettle();
      return gw;
    }

    testWidgets('lists the rooms you are in, marking the ones you host', (t) async {
      await mountList(t, rooms: const [RoomBrief(code: 'ABC234', name: 'Friday', isHost: true), RoomBrief(code: 'ZZZ999', name: 'Chill', isHost: false)]);
      expect(find.text('Friday'), findsOneWidget);
      expect(find.text('You are the host'), findsOneWidget);
      expect(find.text('Chill'), findsOneWidget);
    });

    testWidgets('empty state', (t) async {
      await mountList(t);
      expect(find.text("You're not in any room right now."), findsOneWidget);
    });

    testWidgets('a malformed code is rejected before any navigation (server alphabet has no 0, O, 1, I)', (t) async {
      await mountList(t);
      for (final bad in ['abc', 'ABC10O', '!!!!!!']) {
        await t.enterText(find.byType(TextField), bad);
        await t.tap(find.text('Join'));
        await t.pumpAndSettle();
        expect(find.text('Room codes are 6 letters and numbers.'), findsOneWidget, reason: bad);
        expect(find.textContaining('in room'), findsNothing);
      }
    });

    testWidgets('a valid code (any case) opens that room, upper-cased', (t) async {
      await mountList(t);
      await t.enterText(find.byType(TextField), 'abc234');
      await t.tap(find.text('Join'));
      await t.pumpAndSettle();
      expect(find.text('in room ABC234'), findsOneWidget);
    });

    testWidgets('starting a room opens it', (t) async {
      await mountList(t);
      await t.tap(find.text('Start a room'));
      await t.pumpAndSettle();
      await t.enterText(find.byType(TextField).last, 'Friday night');
      await t.tap(find.text('Start'));
      await t.pumpAndSettle();
      expect(find.text('in room NEW234'), findsOneWidget);
    });

    testWidgets('a free account is told hosting is Premium and offered the plans — joining stays free', (t) async {
      final gw = await mountList(t);
      gw.createError = const AppException('PREMIUM_REQUIRED', 'Hosting a listening room requires Premium', status: 403);
      await t.tap(find.text('Start a room'));
      await t.pumpAndSettle();
      await t.enterText(find.byType(TextField).last, 'Mine');
      await t.tap(find.text('Start'));
      await t.pumpAndSettle();
      expect(find.textContaining('Anyone can join one with a code'), findsOneWidget);
      await t.tap(find.text('See plans'));
      await t.pumpAndSettle();
      expect(find.text('premium page'), findsOneWidget);
    });
  });
}
