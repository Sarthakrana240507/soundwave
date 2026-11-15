import 'package:flutter_test/flutter_test.dart';
import 'package:soundwave_mobile/core/error/app_exception.dart';
import 'package:soundwave_mobile/features/rooms/data/room_mappers.dart';
import 'package:soundwave_mobile/features/rooms/domain/rooms.dart';

// Shape produced by backend roomService.snapshot().
final serverSnapshot = <String, dynamic>{
  'member': true,
  'code': 'ABC234',
  'name': 'Friday night',
  'status': 'open',
  'host': {'id': 'h1', 'displayName': 'Hana'},
  'playback': {
    'song': {'id': 's1', 'title': 'Alpha', 'artist': 'Aurora', 'durationSec': 200, 'coverUrl': null},
    'isPlaying': true,
    'positionMs': 12000,
    'updatedAtServer': '2026-06-01T10:00:00.000Z',
    'revision': 7,
  },
  'queue': [
    {'index': 0, 'song': {'id': 's2', 'title': 'Beta', 'artist': null, 'durationSec': 180, 'coverUrl': 'http://x/c.jpg'}, 'addedBy': 'u1'},
    {'index': 1, 'song': null, 'addedBy': 'u2'},
  ],
  'participants': [
    {'userId': 'h1', 'displayName': 'Hana', 'avatarUrl': null, 'role': 'host', 'online': true},
    {'userId': 'u1', 'displayName': 'Ana', 'avatarUrl': 'http://x/a.png', 'role': 'participant', 'online': false},
  ],
  'serverTime': 1780000000000,
};

void main() {
  test('parses a server snapshot, including a removed song in the queue and offline members', () {
    final s = snapshotFrom(serverSnapshot);
    expect((s.code, s.name, s.hostId, s.hostName, s.open), ('ABC234', 'Friday night', 'h1', 'Hana', true));
    expect(s.playback.song!.title, 'Alpha');
    expect(s.playback.isPlaying, isTrue);
    expect(s.playback.revision, 7);
    expect(s.playback.updatedAtServerMs, DateTime.utc(2026, 6, 1, 10).millisecondsSinceEpoch);
    expect(s.queue.map((q) => q.song?.title), ['Beta', null]);
    expect(s.queue.first.song!.artist, isNull);
    expect(s.online.map((p) => p.displayName), ['Hana']);
  });

  test('an idle room (no song yet) parses cleanly', () {
    final j = {...serverSnapshot, 'playback': {'song': null, 'isPlaying': false, 'positionMs': 0, 'updatedAtServer': '2026-06-01T10:00:00.000Z', 'revision': 0}};
    expect(snapshotFrom(j).playback.song, isNull);
  });

  test('a closed room is reported as not open', () {
    expect(snapshotFrom({...serverSnapshot, 'status': 'closed'}).open, isFalse);
  });

  test('a room song converts to something the audio engine can play, without inventing an artist id', () {
    final song = const RoomSong(id: 's1', title: 'Alpha', artist: 'Aurora', durationSec: 200).toSong();
    expect((song.id, song.title, song.artistName, song.durationSec), ('s1', 'Alpha', 'Aurora', 200));
    expect(const RoomSong(id: 's', title: 't', durationSec: 1).toSong().artistName, 'Unknown artist');
  });

  group('ack parsing', () {
    test('ok → data', () => expect(ackData<Map>({'ok': true, 'data': {'serverTime': 5}}), {'serverTime': 5}));
    test('error → AppException carrying the server code and message', () {
      expect(
        () => ackData<Object?>({'ok': false, 'error': {'code': 'ROOM_FULL', 'message': 'This room is full'}}),
        throwsA(isA<AppException>().having((e) => e.code, 'code', 'ROOM_FULL').having((e) => e.message, 'message', 'This room is full')),
      );
    });
    test('garbage is a clear error rather than a cast crash', () {
      expect(() => ackData<Object?>('nope'), throwsA(isA<AppException>().having((e) => e.code, 'code', 'BAD_ACK')));
    });
  });

  test('control commands match the server\'s payload schema exactly (strict zod: no stray fields)', () {
    expect(controlJson('ABC234', const RoomPlay()), {'action': 'play', 'code': 'ABC234'});
    expect(controlJson('ABC234', const RoomPause(positionMs: 5000)), {'action': 'pause', 'code': 'ABC234', 'positionMs': 5000});
    expect(controlJson('ABC234', const RoomSeek(9000)), {'action': 'seek', 'code': 'ABC234', 'positionMs': 9000});
    expect(controlJson('ABC234', const RoomTrack('s1')), {'action': 'track', 'code': 'ABC234', 'songId': 's1'});
    expect(controlJson('ABC234', const RoomNext()), {'action': 'next', 'code': 'ABC234'});
  });
}
