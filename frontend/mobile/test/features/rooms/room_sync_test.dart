import 'package:flutter_test/flutter_test.dart';
import 'package:soundwave_mobile/features/rooms/domain/room_sync.dart';
import 'package:soundwave_mobile/features/rooms/domain/rooms.dart';

import 'room_fakes.dart';

void main() {
  group('RoomPlayback.targetMs', () {
    test('while playing: stored position plus the time elapsed since the server recorded it', () {
      expect(pb(pos: 5000, at: 100000).targetMs(112500), 17500);
    });
    test('while paused: exactly the stored position, however long ago', () {
      expect(pb(playing: false, pos: 5000, at: 100000).targetMs(999999), 5000);
    });
    test('never goes backwards if our estimate of server time is slightly behind the stamp', () {
      expect(pb(pos: 5000, at: 100000).targetMs(99900), 5000);
    });
  });

  group('estimateClockOffset', () {
    test('uses the lowest-RTT sample and assumes the server stamped mid-flight', () async {
      // local clock script: each ping consumes two reads (t0, t1). server clock is 5000ms ahead of local.
      final rtts = [400, 60, 250, 90, 300];
      var local = 1000;
      final reads = <int>[];
      var i = 0;
      Future<int> ping() async {
        final rtt = rtts[i++];
        final t0 = local;
        reads.add(t0);
        local += rtt;
        return t0 + rtt ~/ 2 + 5000; // server time when it handled the request, if it is 5000 ahead
      }

      final offset = await estimateClockOffset(ping, nowMs: () => local, samples: 5);
      expect(offset, 5000, reason: 'symmetric latency makes the lowest-RTT estimate exact');
    });

    test('a noisy slow sample cannot beat a clean fast one', () async {
      var local = 0;
      var n = 0;
      Future<int> ping() async {
        n++;
        if (n == 1) { local += 1000; return 777; } // slow and wildly off
        local += 20;
        return local - 10 + 300; // fast, offset 300
      }
      expect(await estimateClockOffset(ping, nowMs: () => local, samples: 3), 300);
    });
  });

  group('planSync', () {
    const idle = LocalPlayer();

    test('nothing in the room and nothing playing locally: do nothing', () {
      expect(planSync(server: pb(song: null, playing: false), serverNowMs: 0, local: idle).isNoop, isTrue);
    });

    test('room has no song but we are still playing something: stop', () {
      expect(planSync(server: pb(song: null, playing: false), serverNowMs: 0, local: const LocalPlayer(songId: 'x', playing: true)).stop, isTrue);
    });

    test('a different song loads at the live position, joining mid-track', () {
      final p = planSync(server: pb(pos: 10000, at: 100000), serverNowMs: 130000, local: idle);
      expect(p.loadSong, songA);
      expect(p.seekToMs, 40000);
      expect(p.setPlaying, isTrue);
    });

    test('a paused room loads the song at its frozen position and stays paused', () {
      final p = planSync(server: pb(playing: false, pos: 42000), serverNowMs: 999999, local: idle);
      expect(p.seekToMs, 42000);
      expect(p.setPlaying, isFalse);
    });

    test('the target is clamped to the track length', () {
      final p = planSync(server: pb(pos: 199000, at: 100000), serverNowMs: 160000, local: idle);
      expect(p.seekToMs, 200000);
    });

    test('already in sync (within tolerance): no seek, no restart, no stutter', () {
      final p = planSync(server: pb(pos: 0, at: 100000), serverNowMs: 130000, local: const LocalPlayer(songId: 'sA', positionMs: 30400, playing: true));
      expect(p.isNoop, isTrue);
    });

    test('drifted beyond tolerance: seek only', () {
      final p = planSync(server: pb(pos: 0, at: 100000), serverNowMs: 130000, local: const LocalPlayer(songId: 'sA', positionMs: 28000, playing: true));
      expect(p.seekToMs, 30000);
      expect(p.setPlaying, isNull);
      expect(p.loadSong, isNull);
    });

    test('same position but the host paused: pause only, do not seek', () {
      final p = planSync(server: pb(playing: false, pos: 30000), serverNowMs: 130000, local: const LocalPlayer(songId: 'sA', positionMs: 30100, playing: true));
      expect(p.setPlaying, isFalse);
      expect(p.seekToMs, isNull);
    });
  });

  group('planDriftCorrection', () {
    const local = LocalPlayer(songId: 'sA', playing: true);
    RoomPlayback server() => pb(pos: 0, at: 100000);

    test('ignores wander the listener cannot hear', () {
      expect(planDriftCorrection(server: server(), serverNowMs: 130000, local: const LocalPlayer(songId: 'sA', positionMs: 29000, playing: true)).isNoop, isTrue);
    });
    test('corrects a large wander', () {
      final p = planDriftCorrection(server: server(), serverNowMs: 130000, local: const LocalPlayer(songId: 'sA', positionMs: 26000, playing: true));
      expect(p.seekToMs, 30000);
    });
    test('does not fight a listener who paused locally', () {
      expect(planDriftCorrection(server: server(), serverNowMs: 130000, local: const LocalPlayer(songId: 'sA', positionMs: 0, playing: false)).isNoop, isTrue);
      expect(local.playing, isTrue);
    });
    test('does nothing when the room is paused', () {
      expect(planDriftCorrection(server: pb(playing: false), serverNowMs: 130000, local: const LocalPlayer(songId: 'sA', positionMs: 99999, playing: true)).isNoop, isTrue);
    });
  });
}
