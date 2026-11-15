import 'dart:convert';

import 'package:shared_preferences/shared_preferences.dart';

import '../../music/data/mappers.dart';
import '../domain/queue_model.dart';

class SavedPlayback {
  const SavedPlayback({required this.queue, required this.index, required this.position, required this.shuffle, required this.repeat, required this.speed, required this.volume, required this.source, this.original});
  final QueueModel queue;
  final int index;
  final Duration position;
  final bool shuffle;
  final RepeatSetting repeat;
  final double speed;
  final double volume;
  final String source;
  final dynamic original;
}

/// Persists the queue and position so playback can be restored (paused) after the app is killed.
class QueuePersistence {
  QueuePersistence(this._prefs);
  static const _key = 'sw.playback.v1';
  final SharedPreferences _prefs;

  Future<void> save(QueueModel q, {required Duration position, required double speed, required double volume, required String source}) async {
    if (q.isEmpty) return clear();
    await _prefs.setString(
      _key,
      jsonEncode({
        'queue': q.songs.map(songToJson).toList(),
        'original': q.original?.map(songToJson).toList(),
        'index': q.index,
        'position': position.inMilliseconds,
        'shuffle': q.shuffle,
        'repeat': q.repeat.index,
        'speed': speed,
        'volume': volume,
        'source': source,
      }),
    );
  }

  Future<void> clear() => _prefs.remove(_key);

  /// Returns null if nothing is saved or the data is unreadable (corrupt state must never crash startup).
  SavedPlayback? load() {
    final raw = _prefs.getString(_key);
    if (raw == null) return null;
    try {
      final j = jsonDecode(raw) as Map<String, dynamic>;
      final songs = (j['queue'] as List).map((e) => songFrom(e as Map<String, dynamic>)).toList();
      if (songs.isEmpty) return null;
      final original = (j['original'] as List?)?.map((e) => songFrom(e as Map<String, dynamic>)).toList();
      final index = (j['index'] as num).toInt().clamp(0, songs.length - 1);
      final repeat = RepeatSetting.values[((j['repeat'] as num?)?.toInt() ?? 0).clamp(0, RepeatSetting.values.length - 1)];
      final model = QueueModel(songs: songs, index: index, shuffle: j['shuffle'] as bool? ?? false, repeat: repeat, original: original);
      return SavedPlayback(
        queue: model, index: index, position: Duration(milliseconds: (j['position'] as num?)?.toInt() ?? 0), shuffle: model.shuffle, repeat: repeat,
        speed: (j['speed'] as num?)?.toDouble() ?? 1.0, volume: (j['volume'] as num?)?.toDouble() ?? 1.0, source: j['source'] as String? ?? '',
      );
    } catch (_) {
      _prefs.remove(_key);
      return null;
    }
  }
}
