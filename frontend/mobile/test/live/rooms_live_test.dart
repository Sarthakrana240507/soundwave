// Live contract test: the real RoomGatewayImpl + RoomCubit against the real backend (in-memory DB, fake identity provider).
//
//   cd backend && PORT=4010 npx tsx tests/e2e/server.ts          # in one terminal
//   cd frontend/mobile && SW_LIVE_API=http://localhost:4010 flutter test test/live
//
// Skipped unless SW_LIVE_API is set, so the normal `flutter test` never needs a server.
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:soundwave_mobile/core/network/api_client.dart';
import 'package:soundwave_mobile/features/rooms/data/room_gateway_impl.dart';
import 'package:soundwave_mobile/features/rooms/domain/rooms.dart';
import 'package:soundwave_mobile/features/rooms/presentation/bloc/room_cubit.dart';

import '../helpers.dart';

final base = Platform.environment['SW_LIVE_API'];
final run = DateTime.now().millisecondsSinceEpoch;

class Session {
  Session(this.id, this.api, this.gateway);
  final String id;
  final ApiClient api;
  final RoomGatewayImpl gateway;
}

Future<Session> signIn(String tag, {String plan = 'free'}) async {
  final email = '$tag.$run@example.com';
  final d = Dio(BaseOptions(baseUrl: base!, validateStatus: (s) => true));
  expect((await d.post<dynamic>('/api/v1/auth/register', data: {'email': email, 'password': 'Passw0rd!x', 'displayName': 'User $tag'})).statusCode, 201);
  await d.post<dynamic>('/__e2e/verify', data: {'email': email});
  if (plan != 'free') await d.post<dynamic>('/__e2e/plan', data: {'email': email, 'plan': plan});
  final idToken = (await d.post<dynamic>('/__e2e/signin', data: {'email': email, 'password': 'Passw0rd!x'})).data['idToken'] as String;
  final login = (await d.post<dynamic>('/api/v1/auth/login', data: {'idToken': idToken, 'client': 'mobile', 'rememberMe': true, 'deviceId': 'dev-$tag-$run', 'platform': 'android', 'deviceName': 'test'})).data['data'] as Map;
  final tokens = MemoryTokenStore();
  await tokens.save(accessToken: login['accessToken'] as String, refreshToken: login['refreshToken'] as String?);
  final api = ApiClient(tokens, dio: Dio(BaseOptions(baseUrl: '$base/api/v1')), refreshDio: Dio(BaseOptions(baseUrl: '$base/api/v1')));
  return Session((login['user'] as Map)['id'] as String, api, RoomGatewayImpl(api, tokens, baseUrl: base));
}

Future<void> until(bool Function() cond, {String what = 'condition', int ms = 6000, String Function()? detail}) async {
  final end = DateTime.now().add(Duration(milliseconds: ms));
  while (!cond()) {
    if (DateTime.now().isAfter(end)) fail('timed out waiting for $what${detail == null ? '' : ' — ${detail()}'}');
    await Future<void>.delayed(const Duration(milliseconds: 25));
  }
}

void main() {
  final skip = base == null ? 'set SW_LIVE_API to run against a live backend' : false;

  test('host and listener stay in sync through the real server', () async {
    final host = await signIn('host', plan: 'premium');
    final guest = await signIn('guest');
    final songs = (await host.api.get<List<dynamic>>('/songs', query: {'limit': 2})).data.cast<Map>();
    final songId = songs.first['id'] as String;

    // host creates via REST, then both join over the socket
    final created = await host.gateway.create('Live test');
    expect(created.code, hasLength(6));
    expect(created.hostId, host.id);

    final hostPlayer = FakePlayback();
    final guestPlayer = FakePlayback();
    final hostRoom = RoomCubit(gateway: host.gateway, playback: hostPlayer, code: created.code, meId: host.id, tickEvery: null);
    final guestRoom = RoomCubit(gateway: guest.gateway, playback: guestPlayer, code: created.code, meId: guest.id, tickEvery: null);
    await hostRoom.start();
    await until(() => hostRoom.state.phase == RoomPhase.live, what: 'host live', detail: () => '${hostRoom.state.phase} ${hostRoom.state.errorCode} ${hostRoom.state.errorMessage}');
    await guestRoom.start();
    await until(() => guestRoom.state.phase == RoomPhase.live, what: 'guest live', detail: () => '${guestRoom.state.phase} ${guestRoom.state.errorCode} ${guestRoom.state.errorMessage}');
    expect(hostRoom.isHost, isTrue);
    expect(guestRoom.isHost, isFalse);
    await until(() => (hostRoom.state.snapshot?.online.length ?? 0) == 2, what: 'both online');

    // a listener cannot drive playback — stopped client-side AND by the server
    await guestRoom.control(const RoomNext());
    expect(guestRoom.state.notice, 'Only the host can control playback.');
    await expectLater(guest.gateway.control(created.code, const RoomNext()), throwsA(predicate((e) => e.toString().contains('FORBIDDEN') || e.toString().contains('host'))));

    // anyone can queue; the host starts it; the listener's player loads that song near position 0
    await guestRoom.addSong(songId);
    await until(() => hostRoom.state.snapshot!.queue.length == 1, what: 'queue sync');
    await hostRoom.control(const RoomPlay());
    await until(() => guestPlayer.calls.any((c) => c.startsWith('playQueue:1:0:room:')), what: 'guest starts playing');
    expect(guestRoom.state.snapshot!.playback.song!.id, songId);
    expect(guestRoom.state.snapshot!.playback.isPlaying, isTrue);
    final startedAt = int.parse(guestPlayer.calls.firstWhere((c) => c.startsWith('playQueue')).split(':').last);
    expect(startedAt, lessThan(5), reason: 'joined within a few seconds of the start');

    // host pauses → listener pauses; host seeks → listener seeks
    guestPlayer.calls.clear();
    await hostRoom.control(const RoomPause(positionMs: 2000));
    await until(() => guestRoom.state.snapshot!.playback.isPlaying == false, what: 'pause propagates');
    expect(guestPlayer.snapshot.playing, isFalse);
    await hostRoom.control(const RoomSeek(1000));
    await until(() => guestRoom.state.snapshot!.playback.positionMs == 1000, what: 'seek propagates');

    // listener leaves: host sees them go offline; host closes: nobody is left playing
    await guestRoom.close();
    await until(() => hostRoom.state.snapshot!.online.length == 1, what: 'guest offline', ms: 8000);
    await host.gateway.close(created.code);
    await until(() => hostRoom.state.phase == RoomPhase.closed, what: 'room closed event');
    expect(hostPlayer.calls, contains('stop'));

    await hostRoom.close();
    host.gateway.disconnect();
    guest.gateway.disconnect();
  }, skip: skip, timeout: const Timeout(Duration(seconds: 60)));

  test('free accounts cannot host; joining a bad or full code reports the server\'s reason', () async {
    final free = await signIn('free');
    await expectLater(free.gateway.create('Nope'), throwsA(predicate((e) => e.toString().contains('PREMIUM_REQUIRED'))));

    free.gateway.connect();
    await until(() => free.gateway.isConnected, what: 'socket up');
    await expectLater(free.gateway.join('ZZZZZZ'), throwsA(predicate((e) => e.toString().contains('NOT_FOUND'))));
    free.gateway.disconnect();
  }, skip: skip, timeout: const Timeout(Duration(seconds: 30)));
}
