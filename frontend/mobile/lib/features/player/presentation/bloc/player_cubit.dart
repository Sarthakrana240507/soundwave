import 'dart:async';

import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../music/domain/entities.dart';
import '../../domain/playback.dart';

/// Thin UI-facing mirror of the audio engine's state, plus the commands the screens issue.
class PlayerCubit extends Cubit<PlayerSnapshot> {
  PlayerCubit(this._c) : super(_c.snapshot) {
    _sub = _c.snapshots.listen(emit);
    _err = _c.errors.listen(_errors.add);
  }

  final PlaybackController _c;
  final _errors = StreamController<String>.broadcast();
  late final StreamSubscription<PlayerSnapshot> _sub;
  late final StreamSubscription<String> _err;

  Stream<String> get errors => _errors.stream;

  Future<void> play(List<Song> songs, {int index = 0, String source = '', Duration resumeAt = Duration.zero}) => _c.playQueue(songs, startIndex: index, source: source, resumeAt: resumeAt);
  Future<void> toggle() => _c.togglePlay();
  Future<void> next() => _c.next();
  Future<void> previous() => _c.previous();
  Future<void> jump(int i) => _c.jumpTo(i);
  Future<void> seek(Duration d) => _c.seek(d);
  Future<void> setSpeed(double s) => _c.setSpeed(s);
  Future<void> setVolume(double v) => _c.setVolume(v);
  Future<void> toggleShuffle() => _c.toggleShuffle();
  Future<void> cycleRepeat() => _c.cycleRepeat();
  Future<void> addToQueue(Song s) => _c.enqueue([s]);
  Future<void> playNext(Song s) => _c.enqueue([s], next: true);
  Future<void> removeAt(int i) => _c.removeAt(i);
  Future<void> stop() => _c.stopAndClear();

  @override
  Future<void> close() async {
    await _sub.cancel();
    await _err.cancel();
    await _errors.close();
    return super.close();
  }
}
