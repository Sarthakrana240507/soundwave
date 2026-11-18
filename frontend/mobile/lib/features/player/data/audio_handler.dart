import 'dart:async';

import 'package:audio_service/audio_service.dart';
import 'package:audio_session/audio_session.dart';
import 'package:just_audio/just_audio.dart';
import 'package:uuid/uuid.dart';

import '../../../core/error/app_exception.dart';
import '../../music/domain/entities.dart';
import '../../music/domain/repositories.dart';
import '../domain/playback.dart';
import '../domain/queue_model.dart';
import 'queue_persistence.dart';

/// Background-capable audio engine: just_audio for playback, audio_service for the OS media notification,
/// lock-screen controls and headset buttons, audio_session for focus/interruptions.
class SoundWaveAudioHandler extends BaseAudioHandler with SeekHandler implements PlaybackController {
  SoundWaveAudioHandler({
    required CatalogRepository catalog,
    required HistoryRepository history,
    required QueuePersistence persistence,
    LocalMediaResolver local = const NoLocalMedia(),
    AudioPlayer? player,
  })  : _catalog = catalog,
        _history = history,
        _store = persistence,
        _local = local,
        _player = player ?? AudioPlayer();

  final CatalogRepository _catalog;
  final HistoryRepository _history;
  final QueuePersistence _store;
  final LocalMediaResolver _local;
  final AudioPlayer _player;

  QueueModel _q = QueueModel();
  String _source = '';
  double _speed = 1.0;
  double _volume = 1.0;
  bool _loading = false;
  Duration _position = Duration.zero;
  Duration _duration = Duration.zero;
  Duration _resume = Duration.zero;

  final _snapshots = StreamController<PlayerSnapshot>.broadcast();
  final _errors = StreamController<String>.broadcast();
  final List<StreamSubscription<dynamic>> _subs = [];
  bool _started = false;
  bool _pausedByInterruption = false;
  int _loadGeneration = 0; // discards results of superseded loads (rapid skipping)
  int _remints = 0;
  Timer? _persistTimer;
  _Listen? _listen;

  @override
  PlayerSnapshot get snapshot => PlayerSnapshot(
        queue: _q.songs, index: _q.index, playing: _player.playing, loading: _loading, position: _position, duration: _duration, speed: _speed, volume: _volume,
        shuffle: _q.shuffle, repeat: _q.repeat, source: _source,
      );

  @override
  Stream<PlayerSnapshot> get snapshots => _snapshots.stream;
  @override
  Stream<String> get errors => _errors.stream;

  /// Call once after construction: wires audio focus, player streams and restores the last session (paused).
  Future<void> start() async {
    if (_started) return;
    _started = true;

    final session = await AudioSession.instance;
    await session.configure(const AudioSessionConfiguration.music());
    _subs.add(session.interruptionEventStream.listen((e) {
      if (e.begin) {
        if (e.type == AudioInterruptionType.duck) {
          unawaited(_player.setVolume(_volume * 0.4));
        } else if (_player.playing) {
          _pausedByInterruption = true;
          unawaited(_player.pause());
        }
      } else {
        if (e.type == AudioInterruptionType.duck) {
          unawaited(_player.setVolume(_volume));
        } else if (_pausedByInterruption && e.type == AudioInterruptionType.pause) {
          _pausedByInterruption = false;
          unawaited(_player.play()); // only resume if WE paused it, and only for a "pause" interruption that ended
        } else {
          _pausedByInterruption = false;
        }
      }
    }));
    _subs.add(session.becomingNoisyEventStream.listen((_) => unawaited(_player.pause()))); // headphones unplugged

    _subs.add(_player.playerStateStream.listen((s) {
      if (s.processingState == ProcessingState.completed) {
        unawaited(_onCompleted());
      } else {
        _loading = s.processingState == ProcessingState.loading || s.processingState == ProcessingState.buffering;
        _publish();
      }
    }));
    _subs.add(_player.positionStream.listen((p) {
      final delta = p - (_listen?.lastPosition ?? p);
      if (_listen != null && _player.playing && delta > Duration.zero && delta < const Duration(seconds: 2)) _listen!.listened += delta.inMilliseconds / 1000 / _speed;
      _listen?.lastPosition = p;
      _position = p;
      _publish(throttle: true);
    }));
    _subs.add(_player.durationStream.listen((d) {
      if (d != null) _duration = d;
      _publish();
    }));
    _subs.add(_player.playbackEventStream.listen((_) {}, onError: (Object e, StackTrace st) => unawaited(_remint())));

    final saved = _store.load();
    if (saved != null) {
      _q = saved.queue;
      _speed = saved.speed;
      _volume = saved.volume;
      _source = saved.source;
      _resume = saved.position;
      _position = saved.position;
      _duration = Duration(seconds: _q.current?.durationSec ?? 0);
      await _player.setVolume(_volume);
      await _player.setSpeed(_speed);
      _publish(media: true);
    }
  }

  /* ------------------------- loading ------------------------- */

  Future<Uri> _resolve(Song s, {bool skip = false}) async {
    final path = await _local.localPath(s.id);
    return path != null ? Uri.file(path) : _catalog.streamUrl(s.id, skip: skip);
  }

  /// [skipFrom]: the queue index the user was on when they pressed Next. If the server refuses the skip (free-plan hourly
  /// limit) we go back to it; the audio source was never replaced, so the previous track simply keeps playing.
  Future<void> _loadCurrent({required bool autoplay, int? skipFrom}) async {
    final song = _q.current;
    final gen = ++_loadGeneration;
    await _finishListen(completed: false);
    if (song == null) {
      await _player.stop();
      return _publish(media: true);
    }
    final keptPosition = _position, keptDuration = _duration; // restored if a skip is refused
    _loading = true;
    _position = _resume;
    _duration = Duration(seconds: song.durationSec);
    _remints = 0;
    _publish(media: true);
    try {
      final uri = await _resolve(song, skip: skipFrom != null);
      if (gen != _loadGeneration) return; // user already skipped on
      final dur = uri.scheme == 'file' ? await _player.setFilePath(uri.toFilePath(), initialPosition: _resume) : await _player.setUrl(uri.toString(), initialPosition: _resume);
      if (gen != _loadGeneration) return;
      if (dur != null) _duration = dur;
      _listen = _Listen(song.id, _resume);
      _resume = Duration.zero;
      if (autoplay) unawaited(_player.play());
    } on PlayerException {
      if (gen == _loadGeneration) await _remint();
    } catch (e) {
      if (gen != _loadGeneration) return;
      final ex = AppException.from(e);
      if (ex.code == 'SKIP_LIMIT_REACHED' && skipFrom != null) {
        _q.jump(skipFrom);
        _loading = false;
        _resume = Duration.zero;
        _position = keptPosition;
        _duration = keptDuration;
        _errors.add("You've used all your skips for this hour. Upgrade to Premium for unlimited skips.");
        _publish(media: true);
        return;
      }
      _loading = false;
      await _player.pause();
      _errors.add(ex.status == 403 ? 'This track requires a Premium plan.' : ex.status == 404 ? 'This track is no longer available.' : ex.message);
      _publish();
    }
  }

  /// A signed URL expires after a few minutes. If playback errors mid-track, mint a fresh one and resume where we were.
  Future<void> _remint() async {
    final song = _q.current;
    if (song == null || _remints >= 2) {
      _loading = false;
      _errors.add('Playback failed. Please try again.');
      _publish();
      return;
    }
    _remints++;
    final at = _position;
    final wasPlaying = _player.playing;
    try {
      final uri = await _resolve(song);
      await _player.setUrl(uri.toString(), initialPosition: at);
      if (wasPlaying) unawaited(_player.play());
    } catch (e) {
      _errors.add(AppException.from(e).message);
    }
  }

  Future<void> _onCompleted() async {
    await _finishListen(completed: true);
    final r = _q.next(auto: true);
    switch (r) {
      case NextResult.replay:
        await _player.seek(Duration.zero);
        _listen = _q.current == null ? null : _Listen(_q.current!.id, Duration.zero);
        unawaited(_player.play());
      case NextResult.advanced:
      case NextResult.wrapped:
        await _loadCurrent(autoplay: true);
      case NextResult.ended:
        await _player.pause();
        await _player.seek(Duration.zero);
        _position = Duration.zero;
        _publish();
    }
    _persist();
  }

  /* ------------------------- history ------------------------- */

  Future<void> _finishListen({required bool completed}) async {
    final l = _listen;
    _listen = null;
    if (l == null || l.listened < 1) return;
    final song = _q.songs.where((s) => s.id == l.songId).firstOrNull;
    if (song == null) return;
    const sources = ['home', 'search', 'playlist', 'album', 'artist', 'room', 'radio', 'recommendation'];
    try {
      await _history.record(ListenEvent(
        songId: l.songId, listenedSec: l.listened.round(), completed: completed, skipped: !completed && l.listened < 30, positionSec: l.lastPosition.inSeconds,
        source: sources.firstWhere(_source.startsWith, orElse: () => 'home'), clientEventId: const Uuid().v4(),
      ));
    } catch (_) {/* analytics must never interrupt playback */}
  }

  /* ------------------------- publishing ------------------------- */

  DateTime _lastEmit = DateTime.fromMillisecondsSinceEpoch(0);
  void _publish({bool throttle = false, bool media = false}) {
    final now = DateTime.now();
    if (throttle && now.difference(_lastEmit) < const Duration(milliseconds: 250)) return;
    _lastEmit = now;
    final song = _q.current;
    if (media) {
      queue.add(_q.songs.map(_item).toList());
      mediaItem.add(song == null ? null : _item(song));
    }
    playbackState.add(PlaybackState(
      controls: [MediaControl.skipToPrevious, _player.playing ? MediaControl.pause : MediaControl.play, MediaControl.skipToNext],
      systemActions: const {MediaAction.seek, MediaAction.seekForward, MediaAction.seekBackward},
      androidCompactActionIndices: const [0, 1, 2],
      processingState: _loading ? AudioProcessingState.loading : (song == null ? AudioProcessingState.idle : AudioProcessingState.ready),
      playing: _player.playing,
      updatePosition: _position,
      bufferedPosition: _player.bufferedPosition,
      speed: _speed,
      queueIndex: _q.isEmpty ? null : _q.index,
    ));
    if (!_snapshots.isClosed) _snapshots.add(snapshot);
    _schedulePersist();
  }

  MediaItem _item(Song s) => MediaItem(id: s.id, title: s.title, artist: s.artistName, album: s.albumTitle, duration: Duration(seconds: s.durationSec), artUri: s.coverUrl == null ? null : Uri.tryParse(s.coverUrl!));

  void _schedulePersist() => _persistTimer ??= Timer(const Duration(seconds: 3), () {
        _persistTimer = null;
        _persist();
      });

  void _persist() => unawaited(_store.save(_q, position: _position, speed: _speed, volume: _volume, source: _source));

  /* ------------------------- PlaybackController ------------------------- */

  @override
  Future<void> playQueue(List<Song> songs, {int startIndex = 0, String source = '', Duration resumeAt = Duration.zero}) async {
    if (songs.isEmpty) return;
    _q.setQueue(songs, startIndex);
    _source = source;
    _resume = resumeAt;
    await _loadCurrent(autoplay: true);
    _persist();
  }

  @override
  Future<void> togglePlay() async {
    if (_q.isEmpty) return;
    if (_player.playing) {
      await _player.pause();
      _persist();
    } else if (_player.audioSource == null) {
      await _loadCurrent(autoplay: true); // restored-but-idle session: first Play loads the source
    } else {
      unawaited(_player.play());
    }
    _publish();
  }

  @override
  Future<void> next() async {
    if (_q.isEmpty) return;
    final from = _q.index;
    _q.next(auto: false);
    await _loadCurrent(autoplay: true, skipFrom: from);
  }

  @override
  Future<void> previous() async {
    if (_q.isEmpty) return;
    if (_q.prev(_position)) {
      await _loadCurrent(autoplay: true);
    } else {
      await seek(Duration.zero);
    }
  }

  @override
  Future<void> jumpTo(int index) async {
    if (_q.jump(index)) await _loadCurrent(autoplay: true);
  }

  @override
  Future<void> seek(Duration position) async {
    final clamped = position < Duration.zero ? Duration.zero : (_duration > Duration.zero && position > _duration ? _duration : position);
    _position = clamped;
    if (_player.audioSource != null) await _player.seek(clamped);
    _publish();
  }

  @override
  Future<void> setSpeed(double speed) async {
    _speed = speed.clamp(0.5, 2.0);
    await _player.setSpeed(_speed);
    _publish();
  }

  @override
  Future<void> setVolume(double volume) async {
    _volume = volume.clamp(0.0, 1.0);
    await _player.setVolume(_volume);
    _publish();
  }

  @override
  Future<void> toggleShuffle() async {
    _q.toggleShuffle();
    _publish(media: true);
  }

  @override
  Future<void> cycleRepeat() async {
    _q.cycleRepeat();
    _publish();
  }

  @override
  Future<void> enqueue(List<Song> songs, {bool next = false}) async {
    final wasEmpty = _q.isEmpty;
    _q.enqueue(songs, next: next);
    if (wasEmpty) {
      await _loadCurrent(autoplay: true);
    } else {
      _publish(media: true);
    }
  }

  @override
  Future<void> removeAt(int index) async {
    if (_q.removeAt(index)) _publish(media: true);
  }

  @override
  Future<void> stopAndClear() async {
    await _finishListen(completed: false);
    _loadGeneration++;
    _q.clear();
    await _player.stop();
    _position = Duration.zero;
    _duration = Duration.zero;
    await _store.clear();
    _publish(media: true);
  }

  /* ------------------------- AudioHandler (OS controls) ------------------------- */

  @override
  Future<void> play() async {
    if (!_player.playing) await togglePlay();
  }

  @override
  Future<void> pause() async {
    if (_player.playing) await togglePlay();
  }

  @override
  Future<void> stop() async {
    await _player.pause();
    _persist();
    return super.stop();
  }

  @override
  Future<void> skipToNext() => next();
  @override
  Future<void> skipToPrevious() => previous();
  @override
  Future<void> skipToQueueItem(int index) => jumpTo(index);

  @override
  Future<void> onTaskRemoved() async {
    await _player.pause();
    _persist();
  }

  Future<void> dispose() async {
    _persistTimer?.cancel();
    _persist();
    for (final s in _subs) {
      await s.cancel();
    }
    await _player.dispose();
    await _snapshots.close();
    await _errors.close();
  }
}

class _Listen {
  _Listen(this.songId, this.lastPosition);
  final String songId;
  double listened = 0;
  Duration lastPosition;
}
