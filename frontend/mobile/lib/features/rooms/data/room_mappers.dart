import '../../../core/error/app_exception.dart';
import '../domain/rooms.dart';

typedef Json = Map<String, dynamic>;

RoomSong? _songFrom(Json? j) => j == null
    ? null
    : RoomSong(id: j['id'] as String, title: j['title'] as String, artist: j['artist'] as String?, durationSec: (j['durationSec'] as num?)?.toInt() ?? 0, coverUrl: j['coverUrl'] as String?);

RoomPlayback playbackFrom(Json j) => RoomPlayback(
      song: _songFrom(j['song'] as Json?),
      isPlaying: j['isPlaying'] as bool? ?? false,
      positionMs: (j['positionMs'] as num?)?.toInt() ?? 0,
      updatedAtServerMs: (DateTime.tryParse(j['updatedAtServer'] as String? ?? '') ?? DateTime.fromMillisecondsSinceEpoch(0)).millisecondsSinceEpoch,
      revision: (j['revision'] as num?)?.toInt() ?? 0,
    );

RoomParticipant participantFrom(Json j) => RoomParticipant(
      userId: j['userId'] as String, displayName: j['displayName'] as String? ?? 'Someone', role: j['role'] as String? ?? 'participant',
      online: j['online'] as bool? ?? false, avatarUrl: j['avatarUrl'] as String?,
    );

List<RoomParticipant> participantsFrom(Object? raw) => ((raw as List?) ?? const []).map((p) => participantFrom(p as Json)).toList();

RoomSnapshot snapshotFrom(Json j) {
  final host = (j['host'] as Json?) ?? const {};
  return RoomSnapshot(
    code: j['code'] as String,
    name: j['name'] as String,
    hostId: host['id'] as String? ?? '',
    hostName: host['displayName'] as String?,
    open: (j['status'] as String? ?? 'open') == 'open',
    playback: playbackFrom((j['playback'] as Json?) ?? const {}),
    queue: [for (final q in ((j['queue'] as List?) ?? const [])) RoomQueueItem(index: ((q as Json)['index'] as num).toInt(), song: _songFrom(q['song'] as Json?), addedBy: q['addedBy'] as String? ?? '')],
    participants: participantsFrom(j['participants']),
  );
}

/// Socket acks look like `{ok:true,data}` or `{ok:false,error:{code,message}}`.
T ackData<T>(Object? res) {
  if (res is Map && res['ok'] == true) return res['data'] as T;
  if (res is Map && res['error'] is Map) {
    final e = res['error'] as Map;
    throw AppException((e['code'] ?? 'ERROR').toString(), (e['message'] ?? 'Something went wrong').toString());
  }
  throw const AppException('BAD_ACK', 'Unexpected response from the server.');
}

Json controlJson(String code, RoomControl c) => switch (c) {
      RoomPlay(:final positionMs) => {'action': 'play', 'code': code, 'positionMs': ?positionMs},
      RoomPause(:final positionMs) => {'action': 'pause', 'code': code, 'positionMs': ?positionMs},
      RoomSeek(:final positionMs) => {'action': 'seek', 'code': code, 'positionMs': positionMs},
      RoomTrack(:final songId) => {'action': 'track', 'code': code, 'songId': songId},
      RoomNext() => {'action': 'next', 'code': code},
    };
