import 'dart:math';

import '../../music/domain/entities.dart';

enum RepeatSetting { off, all, one }

/// What happened when the queue was asked to move forward.
enum NextResult {
  /// Moved to a different track.
  advanced,

  /// Same track again from the start (repeat-one on auto-advance).
  replay,

  /// Went past the end and wrapped to the first track (repeat-all, or a manual "next" on the last track).
  wrapped,

  /// Reached the end with repeat off: playback should stop.
  ended,
}

/// Pure queue / shuffle / repeat state machine. No audio, no I/O, so every rule is unit-testable.
class QueueModel {
  QueueModel({List<Song> songs = const [], int index = 0, this.shuffle = false, this.repeat = RepeatSetting.off, List<Song>? original, Random? random})
      : _songs = List.of(songs),
        _original = original == null ? null : List.of(original),
        _index = songs.isEmpty ? 0 : index.clamp(0, songs.length - 1),
        _random = random ?? Random();

  List<Song> _songs;
  List<Song>? _original; // unshuffled order, restored when shuffle is turned off
  int _index;
  bool shuffle;
  RepeatSetting repeat;
  final Random _random;

  List<Song> get songs => List.unmodifiable(_songs);
  List<Song>? get original => _original == null ? null : List.unmodifiable(_original!);
  int get index => _index;
  bool get isEmpty => _songs.isEmpty;
  Song? get current => _songs.isEmpty ? null : _songs[_index];

  List<Song> _shuffled(List<Song> list) {
    final a = List.of(list);
    for (var i = a.length - 1; i > 0; i--) {
      final j = _random.nextInt(i + 1);
      final t = a[i];
      a[i] = a[j];
      a[j] = t;
    }
    return a;
  }

  /// Replace the queue and start at [start]. With shuffle on, the chosen track still plays first.
  void setQueue(List<Song> songs, int start) {
    if (songs.isEmpty) return clear();
    final s = start.clamp(0, songs.length - 1);
    if (shuffle) {
      _original = List.of(songs);
      _songs = [songs[s], ..._shuffled([...songs.sublist(0, s), ...songs.sublist(s + 1)])];
      _index = 0;
    } else {
      _original = null;
      _songs = List.of(songs);
      _index = s;
    }
  }

  NextResult next({required bool auto}) {
    if (_songs.isEmpty) return NextResult.ended;
    if (auto && repeat == RepeatSetting.one) return NextResult.replay;
    if (_index >= _songs.length - 1) {
      if (repeat == RepeatSetting.all || !auto) {
        _index = 0;
        return NextResult.wrapped;
      }
      return NextResult.ended;
    }
    _index++;
    return NextResult.advanced;
  }

  /// Previous: restart the track if more than 3s in (or already first), otherwise go back one.
  bool prev(Duration position) {
    if (_songs.isEmpty) return false;
    if (position > const Duration(seconds: 3) || _index == 0) return false; // false => caller restarts the current track
    _index--;
    return true;
  }

  bool jump(int i) {
    if (i < 0 || i >= _songs.length) return false;
    _index = i;
    return true;
  }

  void enqueue(List<Song> add, {bool next = false}) {
    if (add.isEmpty) return;
    if (_songs.isEmpty) return setQueue(add, 0);
    final at = next ? _index + 1 : _songs.length;
    _songs = [..._songs.sublist(0, at), ...add, ..._songs.sublist(at)];
    _original = _original == null ? null : [..._original!, ...add];
  }

  /// The current track can't be removed (that would be "skip"); returns whether anything was removed.
  bool removeAt(int i) {
    if (i < 0 || i >= _songs.length || i == _index) return false;
    final removed = _songs[i];
    _songs = [..._songs.sublist(0, i), ..._songs.sublist(i + 1)];
    if (i < _index) _index--;
    _original = _original?.where((s) => s.id != removed.id).toList();
    return true;
  }

  void toggleShuffle() {
    final cur = current;
    if (cur == null) {
      shuffle = !shuffle;
      return;
    }
    if (!shuffle) {
      _original = List.of(_songs);
      final rest = [..._songs.sublist(0, _index), ..._songs.sublist(_index + 1)];
      _songs = [cur, ..._shuffled(rest)];
      _index = 0;
      shuffle = true;
    } else {
      final orig = _original ?? _songs;
      _songs = List.of(orig);
      _original = null;
      _index = max(0, _songs.indexWhere((s) => s.id == cur.id));
      shuffle = false;
    }
  }

  void cycleRepeat() => repeat = RepeatSetting.values[(repeat.index + 1) % RepeatSetting.values.length];

  void clear() {
    _songs = [];
    _original = null;
    _index = 0;
  }
}
