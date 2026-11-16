import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:mocktail/mocktail.dart';
import 'package:soundwave_mobile/core/network/token_store.dart';
import 'package:soundwave_mobile/features/authentication/domain/auth.dart';
import 'package:soundwave_mobile/features/music/domain/entities.dart';
import 'package:soundwave_mobile/features/notifications/domain/notifications.dart';
import 'package:soundwave_mobile/features/music/domain/repositories.dart';
import 'package:soundwave_mobile/features/player/domain/playback.dart';
import 'package:soundwave_mobile/features/player/domain/queue_model.dart';

Song song(int n, {bool premium = false, int duration = 100}) => Song(id: 's$n', title: 'Song $n', durationSec: duration + n, artist: const ArtistBrief(id: 'a1', name: 'Aurora'), albumId: 'al1', albumTitle: 'Album', premiumOnly: premium);
List<Song> songs(int count) => List.generate(count, (i) => song(i + 1));

const testUser = AppUser(id: 'u1', email: 'a@b.co', emailVerified: true, displayName: 'Ana Test', role: 'user', plan: 'free');

class MockAuthRepository extends Mock implements AuthRepository {}
class MockCatalog extends Mock implements CatalogRepository {}
class MockDiscovery extends Mock implements DiscoveryRepository {}
class MockSearch extends Mock implements SearchRepository {}
class MockLibrary extends Mock implements LibraryRepository {}
class MockHistory extends Mock implements HistoryRepository {}
class MockNotificationRepo extends Mock implements NotificationRepository {}

/// In-memory token store (no platform keychain in unit tests).
class MemoryTokenStore implements TokenStore {
  MemoryTokenStore({String? refresh}) : _refresh = refresh;
  String? _access;
  String? _refresh;
  int saves = 0;
  @override
  String? get accessToken => _access;
  @override
  Future<void> save({required String accessToken, String? refreshToken}) async {
    saves++;
    _access = accessToken;
    if (refreshToken != null) _refresh = refreshToken;
  }

  @override
  Future<String?> readRefreshToken() async => _refresh;
  @override
  Future<void> clear() async {
    _access = null;
    _refresh = null;
  }
}

/// Dio adapter that answers from a function, so ApiClient is tested without a network.
class FakeAdapter implements HttpClientAdapter {
  FakeAdapter(this.handler);
  final FutureOr<({int status, Object? body})> Function(RequestOptions o) handler;
  final List<RequestOptions> calls = [];

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<List<int>>? requestStream, Future<void>? cancelFuture) async {
    calls.add(options);
    final r = await handler(options);
    return ResponseBody.fromString(jsonEncode(r.body), r.status, headers: {Headers.contentTypeHeader: ['application/json']});
  }

  @override
  void close({bool force = false}) {}
}

({int status, Object? body}) okJson(Object? data, {Map<String, dynamic>? meta}) => (status: 200, body: {'success': true, 'data': data, 'meta': ?meta});
({int status, Object? body}) errJson(int status, String code, String message) => (status: status, body: {'success': false, 'error': {'code': code, 'message': message}});

/// Scriptable playback engine for cubit/widget tests.
class FakePlayback implements PlaybackController {
  final _snaps = StreamController<PlayerSnapshot>.broadcast();
  final _errs = StreamController<String>.broadcast();
  PlayerSnapshot _s = const PlayerSnapshot();
  final List<String> calls = [];

  @override
  PlayerSnapshot get snapshot => _s;
  @override
  Stream<PlayerSnapshot> get snapshots => _snaps.stream;
  @override
  Stream<String> get errors => _errs.stream;

  void push(PlayerSnapshot s) {
    _s = s;
    _snaps.add(s);
  }

  void error(String m) => _errs.add(m);

  @override
  Future<void> playQueue(List<Song> songs, {int startIndex = 0, String source = '', Duration resumeAt = Duration.zero}) async {
    calls.add('playQueue:${songs.length}:$startIndex:$source:${resumeAt.inSeconds}');
    push(_s.copyWith(queue: songs, index: startIndex, playing: true, source: source));
  }

  @override
  Future<void> togglePlay() async {
    calls.add('toggle');
    push(_s.copyWith(playing: !_s.playing));
  }

  @override
  Future<void> next() async => calls.add('next');
  @override
  Future<void> previous() async => calls.add('previous');
  @override
  Future<void> jumpTo(int index) async => calls.add('jump:$index');
  @override
  Future<void> seek(Duration position) async => calls.add('seek:${position.inSeconds}');
  @override
  Future<void> setSpeed(double speed) async => calls.add('speed:$speed');
  @override
  Future<void> setVolume(double volume) async => calls.add('volume:$volume');
  @override
  Future<void> toggleShuffle() async => calls.add('shuffle');
  @override
  Future<void> cycleRepeat() async => calls.add('repeat');
  @override
  Future<void> enqueue(List<Song> songs, {bool next = false}) async => calls.add('enqueue:${songs.length}:$next');
  @override
  Future<void> removeAt(int index) async => calls.add('remove:$index');
  @override
  Future<void> stopAndClear() async {
    calls.add('stop');
    push(const PlayerSnapshot());
  }
}

PlayerSnapshot snapshotOf(List<Song> q, {int index = 0, bool playing = false, RepeatSetting repeat = RepeatSetting.off}) => PlayerSnapshot(queue: q, index: index, playing: playing, repeat: repeat);
