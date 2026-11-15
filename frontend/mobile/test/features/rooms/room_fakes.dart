import 'dart:async';

import 'package:soundwave_mobile/core/error/app_exception.dart';
import 'package:soundwave_mobile/features/rooms/domain/rooms.dart';

const songA = RoomSong(id: 'sA', title: 'Alpha', artist: 'Aurora', durationSec: 200);
const songB = RoomSong(id: 'sB', title: 'Beta', artist: 'Aurora', durationSec: 180);

RoomPlayback pb({RoomSong? song = songA, bool playing = true, int pos = 0, int at = 100000, int rev = 1}) =>
    RoomPlayback(song: song, isPlaying: playing, positionMs: pos, updatedAtServerMs: at, revision: rev);

RoomSnapshot snap({RoomPlayback? playback, String host = 'host1', List<RoomQueueItem> queue = const [], String code = 'ABC234'}) => RoomSnapshot(
      code: code, name: 'Friday', hostId: host, hostName: 'Hana', playback: playback ?? pb(), queue: queue,
      participants: const [RoomParticipant(userId: 'host1', displayName: 'Hana', role: 'host', online: true), RoomParticipant(userId: 'u1', displayName: 'Ana', role: 'participant', online: true)],
    );

class FakeGateway implements RoomGateway {
  final _state = StreamController<RoomSnapshot>.broadcast();
  final _parts = StreamController<List<RoomParticipant>>.broadcast();
  final _closed = StreamController<String>.broadcast();
  final _conn = StreamController<bool>.broadcast();
  bool connected = false;
  final List<String> calls = [];
  RoomSnapshot? joinResult;
  Object? joinError;
  Object? controlError;
  Object? queueError;
  int serverClockMs = 0; // what time:sync returns
  Future<void> Function()? onServerTime;

  @override
  bool get isConnected => connected;
  @override
  Stream<bool> get connection => _conn.stream;
  @override
  Stream<RoomSnapshot> get states => _state.stream;
  @override
  Stream<List<RoomParticipant>> get participants => _parts.stream;
  @override
  Stream<String> get closed => _closed.stream;

  void pushState(RoomSnapshot s) => _state.add(s);
  void pushParticipants(List<RoomParticipant> p) => _parts.add(p);
  void pushClosed(String code) => _closed.add(code);
  void setConnected(bool v) {
    connected = v;
    _conn.add(v);
  }

  @override
  void connect() => calls.add('connect');
  @override
  void disconnect() => calls.add('disconnect');
  @override
  Future<int> serverTime() async => serverClockMs;

  @override
  Future<RoomSnapshot> join(String code) async {
    calls.add('join:$code');
    if (joinError != null) throw joinError!;
    return joinResult!;
  }

  @override
  Future<void> leave(String code) async => calls.add('leave:$code');
  @override
  Future<void> control(String code, RoomControl c) async {
    calls.add('control:${c.runtimeType}');
    if (controlError != null) throw controlError!;
  }

  @override
  Future<void> queueAdd(String code, String songId) async {
    calls.add('add:$songId');
    if (queueError != null) throw queueError!;
  }

  @override
  Future<void> queueRemove(String code, int index) async => calls.add('remove:$index');
  @override
  Future<List<RoomBrief>> mine() async => const [];
  @override
  Future<RoomSnapshot> create(String name) async => joinResult!;
  @override
  Future<void> close(String code) async => calls.add('close:$code');
}

AppException roomFull() => const AppException('ROOM_FULL', 'This room is full', status: 409);
