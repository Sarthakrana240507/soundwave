import 'package:equatable/equatable.dart';

import '../../music/domain/entities.dart';
import 'queue_model.dart';

class PlayerSnapshot extends Equatable {
  const PlayerSnapshot({
    this.queue = const [], this.index = 0, this.playing = false, this.loading = false, this.position = Duration.zero, this.duration = Duration.zero,
    this.speed = 1.0, this.volume = 1.0, this.shuffle = false, this.repeat = RepeatSetting.off, this.source = '',
  });

  final List<Song> queue;
  final int index;
  final bool playing;
  final bool loading;
  final Duration position;
  final Duration duration;
  final double speed;
  final double volume;
  final bool shuffle;
  final RepeatSetting repeat;
  final String source;

  Song? get current => queue.isEmpty ? null : queue[index.clamp(0, queue.length - 1)];
  bool get hasQueue => queue.isNotEmpty;

  PlayerSnapshot copyWith({List<Song>? queue, int? index, bool? playing, bool? loading, Duration? position, Duration? duration, double? speed, double? volume, bool? shuffle, RepeatSetting? repeat, String? source}) => PlayerSnapshot(
        queue: queue ?? this.queue, index: index ?? this.index, playing: playing ?? this.playing, loading: loading ?? this.loading, position: position ?? this.position,
        duration: duration ?? this.duration, speed: speed ?? this.speed, volume: volume ?? this.volume, shuffle: shuffle ?? this.shuffle, repeat: repeat ?? this.repeat, source: source ?? this.source,
      );

  @override
  List<Object?> get props => [queue, index, playing, loading, position, duration, speed, volume, shuffle, repeat, source];
}

/// What the UI needs from the audio engine. The real implementation wraps audio_service + just_audio; tests use a fake.
abstract class PlaybackController {
  PlayerSnapshot get snapshot;
  Stream<PlayerSnapshot> get snapshots;

  /// User-facing problems (premium required, track removed, network) for the UI to show.
  Stream<String> get errors;

  Future<void> playQueue(List<Song> songs, {int startIndex = 0, String source = '', Duration resumeAt = Duration.zero});
  Future<void> togglePlay();
  Future<void> next();
  Future<void> previous();
  Future<void> jumpTo(int index);
  Future<void> seek(Duration position);
  Future<void> setSpeed(double speed);
  Future<void> setVolume(double volume);
  Future<void> toggleShuffle();
  Future<void> cycleRepeat();
  Future<void> enqueue(List<Song> songs, {bool next = false});
  Future<void> removeAt(int index);
  Future<void> stopAndClear();
}

/// Lets downloads (offline mode) supply a local file for a song. Returns null when the song isn't downloaded or its license expired.
abstract class LocalMediaResolver {
  Future<String?> localPath(String songId);
}

/// The audio handler is built before dependency injection finishes; this resolves the real source on first use.
class LazyMediaResolver implements LocalMediaResolver {
  LazyMediaResolver(this._source);
  final LocalMediaResolver? Function() _source;
  @override
  Future<String?> localPath(String songId) async => _source()?.localPath(songId);
}

class NoLocalMedia implements LocalMediaResolver {
  const NoLocalMedia();
  @override
  Future<String?> localPath(String songId) async => null;
}
