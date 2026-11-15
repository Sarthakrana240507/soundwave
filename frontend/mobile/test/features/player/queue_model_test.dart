import 'dart:math';

import 'package:flutter_test/flutter_test.dart';
import 'package:soundwave_mobile/features/player/domain/queue_model.dart';

import '../../helpers.dart';

List<String> ids(QueueModel q) => q.songs.map((s) => s.id).toList();

void main() {
  group('navigation', () {
    test('starts at the chosen index', () {
      final q = QueueModel()..setQueue(songs(5), 2);
      expect(q.index, 2);
      expect(q.current!.id, 's3');
    });

    test('next advances; manual next on the last track wraps and keeps playing', () {
      final q = QueueModel()..setQueue(songs(3), 1);
      expect(q.next(auto: false), NextResult.advanced);
      expect(q.index, 2);
      expect(q.next(auto: false), NextResult.wrapped);
      expect(q.index, 0);
    });

    test('auto-advance: repeat off ends, repeat all wraps, repeat one replays', () {
      final q = QueueModel()..setQueue(songs(2), 1);
      expect(q.next(auto: true), NextResult.ended);
      expect(q.index, 1);
      q.repeat = RepeatSetting.all;
      expect(q.next(auto: true), NextResult.wrapped);
      expect(q.index, 0);
      q.repeat = RepeatSetting.one;
      expect(q.next(auto: true), NextResult.replay);
      expect(q.index, 0);
    });

    test('prev restarts the track after 3s, otherwise goes back (never below zero)', () {
      final q = QueueModel()..setQueue(songs(3), 2);
      expect(q.prev(const Duration(seconds: 10)), isFalse);
      expect(q.index, 2);
      expect(q.prev(const Duration(seconds: 1)), isTrue);
      expect(q.index, 1);
      q.jump(0);
      expect(q.prev(const Duration(seconds: 1)), isFalse);
      expect(q.index, 0);
    });

    test('jump validates bounds; empty queue is safe everywhere', () {
      final q = QueueModel()..setQueue(songs(2), 0);
      expect(q.jump(5), isFalse);
      expect(q.jump(-1), isFalse);
      final e = QueueModel();
      expect(e.next(auto: true), NextResult.ended);
      expect(e.prev(Duration.zero), isFalse);
      expect(e.current, isNull);
      expect(e.removeAt(0), isFalse);
    });

    test('repeat cycles off -> all -> one -> off', () {
      final q = QueueModel();
      final seen = [q.repeat];
      for (var i = 0; i < 3; i++) {
        q.cycleRepeat();
        seen.add(q.repeat);
      }
      expect(seen, [RepeatSetting.off, RepeatSetting.all, RepeatSetting.one, RepeatSetting.off]);
    });
  });

  group('shuffle', () {
    test('keeps the current song first, permutes the rest, and restores order when turned off', () {
      final q = QueueModel(random: Random(7))..setQueue(songs(6), 2);
      q.toggleShuffle();
      expect(q.songs.first.id, 's3');
      expect(q.index, 0);
      expect(ids(q)..sort(), ['s1', 's2', 's3', 's4', 's5', 's6']);
      q.toggleShuffle();
      expect(ids(q), ['s1', 's2', 's3', 's4', 's5', 's6']);
      expect(q.current!.id, 's3'); // still on the same song
    });

    test('starting playback with shuffle on begins with the chosen track', () {
      final q = QueueModel(shuffle: true, random: Random(1))..setQueue(songs(5), 3);
      expect(q.songs.first.id, 's4');
      expect(q.original, hasLength(5));
    });

    test('same seed gives the same order (deterministic for tests)', () {
      List<String> run() => ids(QueueModel(random: Random(42))..setQueue(songs(8), 0)..toggleShuffle());
      expect(run(), run());
    });
  });

  group('editing', () {
    test('enqueue appends; play-next inserts after the current track', () {
      final q = QueueModel()..setQueue(songs(3), 0);
      q.enqueue([song(9)]);
      q.enqueue([song(8)], next: true);
      expect(ids(q), ['s1', 's8', 's2', 's3', 's9']);
    });

    test('enqueue on an empty queue starts a queue', () {
      final q = QueueModel()..enqueue([song(1)]);
      expect(ids(q), ['s1']);
    });

    test('removeAt keeps the current track current; the current track cannot be removed', () {
      final q = QueueModel()..setQueue(songs(5), 2);
      expect(q.removeAt(0), isTrue);
      expect(q.current!.id, 's3');
      expect(q.removeAt(q.index), isFalse);
      expect(q.songs, hasLength(4));
    });

    test('removing while shuffled also removes from the original order', () {
      final q = QueueModel(random: Random(3))..setQueue(songs(4), 0)..toggleShuffle();
      final victim = q.songs.last;
      q.removeAt(q.songs.length - 1);
      q.toggleShuffle();
      expect(q.songs.map((s) => s.id), isNot(contains(victim.id)));
    });

    test('clear empties everything', () {
      final q = QueueModel()..setQueue(songs(3), 1)..clear();
      expect(q.isEmpty, isTrue);
      expect(q.index, 0);
    });
  });
}
