import 'package:flutter_test/flutter_test.dart';
import 'package:soundwave_mobile/core/error/app_exception.dart';
import 'package:soundwave_mobile/features/rooms/domain/rooms.dart';
import 'package:soundwave_mobile/features/rooms/presentation/bloc/room_cubit.dart';

import '../../helpers.dart';
import 'room_fakes.dart';

Future<void> flush() => Future<void>.delayed(const Duration(milliseconds: 5));

void main() {
  late FakeGateway gw;
  late FakePlayback player;
  var clock = 130000; // local clock

  RoomCubit make({String me = 'u1'}) => RoomCubit(gateway: gw, playback: player, code: 'ABC234', meId: me, nowMs: () => clock, tickEvery: null);

  setUp(() {
    gw = FakeGateway();
    player = FakePlayback();
    clock = 130000;
    gw.serverClockMs = 130000; // clocks agree unless a test says otherwise
    gw.joinResult = snap(playback: pb(pos: 10000, at: 100000, rev: 3)); // track started 30s ago → should be at 40s
  });

  test('joining: syncs the clock, joins, and starts the track at the live position', () async {
    final c = make();
    gw.connected = true;
    await c.start();
    await flush();
    expect(c.state.phase, RoomPhase.live);
    expect(gw.calls, contains('join:ABC234'));
    expect(player.calls.single, 'playQueue:1:0:room:40');
    expect(c.state.snapshot!.name, 'Friday');
    await c.close();
  });

  test('connects first when the socket is not up yet, then joins when it comes up', () async {
    final c = make();
    await c.start();
    expect(gw.calls, ['connect']);
    expect(c.state.phase, RoomPhase.joining);
    gw.setConnected(true);
    await flush();
    expect(c.state.phase, RoomPhase.live);
    await c.close();
  });

  test('a device whose clock is 20s slow still lands on the right second (offset correction)', () async {
    clock = 110000; // local clock 20s behind the server's 130000
    final c = make();
    gw.connected = true;
    await c.start();
    await flush();
    expect(player.calls.single, 'playQueue:1:0:room:40', reason: 'without correction we would have started at 20s');
    await c.close();
  });

  test('a paused room loads the song but does not start playing', () async {
    gw.joinResult = snap(playback: pb(playing: false, pos: 25000, rev: 2));
    final c = make();
    gw.connected = true;
    await c.start();
    await flush();
    expect(player.calls, ['playQueue:1:0:room:25', 'toggle']); // fake engine autoplays on load; we pause it to match the room
    expect(player.snapshot.playing, isFalse);
    await c.close();
  });

  test('host pause arrives as state: pause only when we are already at that spot', () async {
    final c = make();
    gw.connected = true;
    await c.start();
    await flush();
    player.push(player.snapshot.copyWith(position: const Duration(seconds: 41)));
    player.calls.clear();

    gw.pushState(snap(playback: pb(playing: false, pos: 41000, at: 130000, rev: 4)));
    await flush();
    expect(player.calls, ['toggle'], reason: 'no reload and no seek for a listener that is already in sync');
    expect(player.snapshot.playing, isFalse);
    await c.close();
  });

  test('host pause freezes everyone at the same spot, so a listener who was behind seeks there first', () async {
    final c = make();
    gw.connected = true;
    await c.start();
    await flush();
    player.push(player.snapshot.copyWith(position: const Duration(seconds: 38)));
    player.calls.clear();
    gw.pushState(snap(playback: pb(playing: false, pos: 41000, at: 130000, rev: 4)));
    await flush();
    expect(player.calls, ['seek:41', 'toggle']);
    await c.close();
  });

  test('host seek moves the player, nothing else', () async {
    final c = make();
    gw.connected = true;
    await c.start();
    await flush();
    player.push(player.snapshot.copyWith(position: const Duration(seconds: 40)));
    player.calls.clear();
    gw.pushState(snap(playback: pb(pos: 120000, at: 130000, rev: 4)));
    await flush();
    expect(player.calls, ['seek:120']);
    await c.close();
  });

  test('a late, older broadcast never rolls the room back', () async {
    final c = make();
    gw.connected = true;
    await c.start();
    await flush();
    gw.pushState(snap(playback: pb(song: songB, pos: 0, at: 130000, rev: 5)));
    await flush();
    player.calls.clear();
    gw.pushState(snap(playback: pb(song: songA, pos: 0, at: 100000, rev: 4)));
    await flush();
    expect(player.calls, isEmpty);
    expect(c.state.snapshot!.playback.song, songB);
    await c.close();
  });

  test('participant updates replace the list without touching playback', () async {
    final c = make();
    gw.connected = true;
    await c.start();
    await flush();
    player.calls.clear();
    gw.pushParticipants(const [RoomParticipant(userId: 'host1', displayName: 'Hana', role: 'host', online: true)]);
    await flush();
    expect(c.state.snapshot!.participants, hasLength(1));
    expect(player.calls, isEmpty);
    await c.close();
  });

  test('when the host closes the room we stop the music and say so', () async {
    final c = make();
    gw.connected = true;
    await c.start();
    await flush();
    gw.pushClosed('OTHER1'); // a different room: ignored
    await flush();
    expect(c.state.phase, RoomPhase.live);
    gw.pushClosed('ABC234');
    await flush();
    expect(c.state.phase, RoomPhase.closed);
    expect(player.calls, contains('stop'));
    await c.close();
  });

  group('connection loss', () {
    test('shows reconnecting, then rejoins and resyncs to wherever the room has moved on to', () async {
      final c = make();
      gw.connected = true;
      await c.start();
      await flush();
      gw.setConnected(false);
      await flush();
      expect(c.state.phase, RoomPhase.reconnecting);

      clock = 160000; // 30s passed while offline
      gw.serverClockMs = 160000;
      gw.joinResult = snap(playback: pb(song: songB, pos: 0, at: 150000, rev: 1)); // lower revision than before: a join is authoritative
      player.calls.clear();
      gw.setConnected(true);
      await flush();
      expect(c.state.phase, RoomPhase.live);
      expect(c.state.snapshot!.playback.song, songB);
      expect(player.calls.first, 'playQueue:1:0:room:10');
      await c.close();
    });
  });

  group('failures', () {
    for (final code in ['ROOM_FULL', 'ROOM_CLOSED', 'NOT_FOUND']) {
      test('$code is reported to the screen, with no audio started', () async {
        gw.joinError = AppException(code, 'msg for $code');
        final c = make();
        gw.connected = true;
        await c.start();
        await flush();
        expect(c.state.phase, RoomPhase.failed);
        expect(c.state.errorCode, code);
        expect(c.state.errorMessage, 'msg for $code');
        expect(player.calls, isEmpty);
        await c.close();
      });
    }
  });

  group('controls', () {
    test('only the host can drive playback; a listener is stopped before any network call', () async {
      final c = make(me: 'u1');
      gw.connected = true;
      await c.start();
      await flush();
      expect(c.isHost, isFalse);
      await c.control(const RoomNext());
      expect(gw.calls.where((x) => x.startsWith('control')), isEmpty);
      expect(c.state.notice, 'Only the host can control playback.');
      await c.close();
    });

    test('the host\'s commands go to the server', () async {
      final c = make(me: 'host1');
      gw.connected = true;
      await c.start();
      await flush();
      expect(c.isHost, isTrue);
      await c.control(const RoomPause(positionMs: 5000));
      await c.control(const RoomSeek(9000));
      expect(gw.calls.where((x) => x.startsWith('control')), ['control:RoomPause', 'control:RoomSeek']);
      await c.close();
    });

    test('anyone in the room can add songs; a server refusal is shown, not swallowed', () async {
      final c = make();
      gw.connected = true;
      await c.start();
      await flush();
      await c.addSong('sX');
      expect(gw.calls, contains('add:sX'));
      gw.queueError = const AppException('QUEUE_FULL', 'The queue is full');
      await c.addSong('sY');
      expect(c.state.notice, 'The queue is full');
      await c.close();
    });

    test('the server rejecting a control keeps its message for the user', () async {
      gw.controlError = const AppException('FORBIDDEN', 'Only the host can control playback');
      final c = make(me: 'host1');
      gw.connected = true;
      await c.start();
      await flush();
      await c.control(const RoomNext());
      expect(c.state.notice, 'Only the host can control playback');
      await c.close();
    });
  });

  group('drift correction (tick)', () {
    test('a listener who wandered 5s off is pulled back; one who is close is left alone', () async {
      final c = make();
      gw.connected = true;
      await c.start();
      await flush();
      clock = 140000; // 10s later the room is at 50s
      gw.serverClockMs = 140000;
      player.calls.clear();
      player.push(player.snapshot.copyWith(position: const Duration(milliseconds: 49500)));
      await c.tick();
      expect(player.calls, isEmpty);
      player.push(player.snapshot.copyWith(position: const Duration(seconds: 44)));
      await c.tick();
      expect(player.calls, ['seek:50']);
      await c.close();
    });

    test('does nothing while reconnecting', () async {
      final c = make();
      gw.connected = true;
      await c.start();
      await flush();
      gw.setConnected(false);
      await flush();
      player.calls.clear();
      player.push(player.snapshot.copyWith(position: const Duration(seconds: 1)));
      await c.tick();
      expect(player.calls, isEmpty);
      await c.close();
    });
  });

  group('leaving', () {
    test('leave tells the server once and stops the audio', () async {
      final c = make();
      gw.connected = true;
      await c.start();
      await flush();
      await c.leave();
      await c.leave();
      expect(gw.calls.where((x) => x.startsWith('leave')), ['leave:ABC234']);
      expect(player.calls, contains('stop'));
      await c.close();
    });

    test('disposing the screen counts as leaving, so nobody stays as a ghost listener', () async {
      final c = make();
      gw.connected = true;
      await c.start();
      await flush();
      await c.close();
      expect(gw.calls, contains('leave:ABC234'));
    });

    test('events arriving after leaving are ignored', () async {
      final c = make();
      gw.connected = true;
      await c.start();
      await flush();
      await c.leave();
      player.calls.clear();
      gw.pushState(snap(playback: pb(song: songB, rev: 9)));
      await flush();
      expect(player.calls, isEmpty);
      await c.close();
    });
  });
}
