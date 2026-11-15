import 'dart:async';

import 'package:socket_io_client/socket_io_client.dart' as io;

import '../../../config/env.dart';
import '../../../core/error/app_exception.dart';
import '../../../core/network/api_client.dart';
import '../../../core/network/token_store.dart';
import '../domain/rooms.dart';
import 'room_mappers.dart';

/// REST for room management, Socket.IO for everything live. One shared connection per app session.
class RoomGatewayImpl implements RoomGateway {
  RoomGatewayImpl(this._api, this._tokens, {String? baseUrl}) : _baseUrl = baseUrl ?? Env.apiBaseUrl;
  final String _baseUrl;
  final ApiClient _api;
  final TokenStore _tokens;

  io.Socket? _socket;
  DateTime _lastAuthRetry = DateTime.fromMillisecondsSinceEpoch(0);
  final _state = StreamController<RoomSnapshot>.broadcast();
  final _parts = StreamController<List<RoomParticipant>>.broadcast();
  final _closed = StreamController<String>.broadcast();
  final _conn = StreamController<bool>.broadcast();

  @override
  bool get isConnected => _socket?.connected ?? false;
  @override
  Stream<bool> get connection => _conn.stream;
  @override
  Stream<RoomSnapshot> get states => _state.stream;
  @override
  Stream<List<RoomParticipant>> get participants => _parts.stream;
  @override
  Stream<String> get closed => _closed.stream;

  @override
  void connect() {
    final existing = _socket;
    if (existing != null) {
      if (!existing.connected) existing.connect();
      return;
    }
    final s = io.io(
      _baseUrl,
      io.OptionBuilder().setTransports(['websocket']).enableForceNew().disableAutoConnect().enableReconnection().setReconnectionDelayMax(8000).build(),
    );
    // Evaluated on every (re)connect, so a token refreshed in the meantime is used.
    s.auth = (void Function(Map<String, dynamic>) cb) => cb({'token': _tokens.accessToken});
    s.onConnect((_) => _conn.add(true));
    s.onDisconnect((_) => _conn.add(false));
    s.onConnectError((err) async {
      if (!err.toString().contains('UNAUTHORIZED')) return;
      // The access token expired: refresh it once (rate-limited so a revoked session can't loop), then reconnect.
      final now = DateTime.now();
      if (now.difference(_lastAuthRetry) < const Duration(seconds: 5)) return;
      _lastAuthRetry = now;
      if (await _api.refreshAccessToken() != null) _socket?.connect();
    });
    s.on('room:state', (d) {
      if (d is Map) _state.add(snapshotFrom(Map<String, dynamic>.from(d)));
    });
    s.on('room:participants', (d) => _parts.add(participantsFrom(d)));
    s.on('room:closed', (d) {
      if (d is Map && d['code'] is String) _closed.add(d['code'] as String);
    });
    _socket = s..connect();
  }

  @override
  void disconnect() {
    _socket?.dispose();
    _socket = null;
  }

  Future<T> _emit<T>(String event, Object? payload) {
    final s = _socket;
    if (s == null || !s.connected) return Future.error(const AppException('NETWORK', "Can't reach the server. Check your connection."));
    final c = Completer<T>();
    s.emitWithAck(event, payload, ack: (dynamic res, [dynamic _]) {
      if (c.isCompleted) return;
      try {
        c.complete(ackData<T>(res));
      } catch (e) {
        c.completeError(e);
      }
    });
    return c.future.timeout(const Duration(seconds: 8), onTimeout: () => throw const AppException('TIMEOUT', 'The server took too long to respond.'));
  }

  @override
  // The server handler is (payload, ack). A null payload is dropped by the client library and the ack would then arrive in the
  // payload slot, so the request would never be answered. Always send an object.
  Future<int> serverTime() async => ((await _emit<Map>('time:sync', <String, dynamic>{}))['serverTime'] as num).toInt();

  @override
  Future<RoomSnapshot> join(String code) async => snapshotFrom(Map<String, dynamic>.from(await _emit<Map>('room:join', {'code': code})));

  @override
  Future<void> leave(String code) async {
    await _emit<Object?>('room:leave', {'code': code});
  }

  @override
  Future<void> control(String code, RoomControl c) async {
    await _emit<Object?>('playback:control', controlJson(code, c));
  }

  @override
  Future<void> queueAdd(String code, String songId) async {
    await _emit<Object?>('queue:add', {'code': code, 'songId': songId});
  }

  @override
  Future<void> queueRemove(String code, int index) async {
    await _emit<Object?>('queue:remove', {'code': code, 'index': index});
  }

  @override
  Future<List<RoomBrief>> mine() async => [
        for (final r in (await _api.get<List<dynamic>>('/rooms')).data) RoomBrief(code: (r as Map)['code'] as String, name: r['name'] as String, isHost: r['isHost'] as bool? ?? false),
      ];

  @override
  Future<RoomSnapshot> create(String name) async => snapshotFrom((await _api.post<Map<String, dynamic>>('/rooms', body: {'name': name})).data);

  @override
  Future<void> close(String code) async {
    await _api.delete<dynamic>('/rooms/$code');
  }
}
