import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:soundwave_mobile/core/error/app_exception.dart';
import 'package:soundwave_mobile/core/network/api_client.dart';

import '../helpers.dart';

ApiClient client(FakeAdapter api, MemoryTokenStore tokens, {FakeAdapter? refresh}) {
  final dio = Dio(BaseOptions(baseUrl: 'http://test/api/v1'))..httpClientAdapter = api;
  final rdio = Dio(BaseOptions(baseUrl: 'http://test/api/v1'))..httpClientAdapter = refresh ?? FakeAdapter((_) => errJson(500, 'X', 'unused'));
  return ApiClient(tokens, dio: dio, refreshDio: rdio);
}

void main() {
  test('unwraps the envelope, including pagination meta, and sends the bearer token', () async {
    final tokens = MemoryTokenStore()..save(accessToken: 'tok');
    final adapter = FakeAdapter((o) => okJson([1, 2], meta: {'nextCursor': 'abc', 'limit': 2}));
    final r = await client(adapter, tokens).get<List<dynamic>>('/songs', query: {'limit': 2, 'cursor': null});
    expect(r.data, [1, 2]);
    expect(r.nextCursor, 'abc');
    expect(adapter.calls.single.headers['Authorization'], 'Bearer tok');
    expect(adapter.calls.single.queryParameters, {'limit': 2}); // null params are dropped
  });

  group('error mapping', () {
    test('uses the server error envelope', () async {
      final api = FakeAdapter((_) => errJson(409, 'VERSION_CONFLICT', 'stale'));
      await expectLater(
        client(api, MemoryTokenStore()).get<dynamic>('/x'),
        throwsA(isA<AppException>().having((e) => e.code, 'code', 'VERSION_CONFLICT').having((e) => e.status, 'status', 409).having((e) => e.message, 'message', 'stale')),
      );
    });

    test('connection failures become a friendly NETWORK error', () async {
      final api = FakeAdapter((o) => throw DioException.connectionError(requestOptions: o, reason: 'offline'));
      await expectLater(client(api, MemoryTokenStore()).get<dynamic>('/x'), throwsA(isA<AppException>().having((e) => e.isNetwork, 'isNetwork', true)));
    });

    test('non-envelope responses are rejected cleanly', () async {
      final api = FakeAdapter((_) => (status: 200, body: 'not json object'));
      await expectLater(client(api, MemoryTokenStore()).get<dynamic>('/x'), throwsA(isA<AppException>().having((e) => e.code, 'code', 'BAD_RESPONSE')));
    });
  });

  group('refresh-token rotation', () {
    test('a 401 refreshes once, stores the rotated tokens, and retries the request', () async {
      final tokens = MemoryTokenStore(refresh: 'r1')..save(accessToken: 'old');
      var first = true;
      final api = FakeAdapter((o) {
        if (o.headers['Authorization'] == 'Bearer new') return okJson({'hello': 'world'});
        if (first) {
          first = false;
          return errJson(401, 'UNAUTHORIZED', 'expired');
        }
        return errJson(401, 'UNAUTHORIZED', 'expired');
      });
      final refresh = FakeAdapter((o) => okJson({'accessToken': 'new', 'refreshToken': 'r2'}));
      final r = await client(api, tokens, refresh: refresh).get<Map<String, dynamic>>('/me');
      expect(r.data['hello'], 'world');
      expect(tokens.accessToken, 'new');
      expect(await tokens.readRefreshToken(), 'r2');
      expect(refresh.calls.single.data, {'refreshToken': 'r1'});
    });

    test('concurrent 401s share ONE refresh (rotation must never replay the old refresh token)', () async {
      final tokens = MemoryTokenStore(refresh: 'r1')..save(accessToken: 'old');
      final api = FakeAdapter((o) => o.headers['Authorization'] == 'Bearer new' ? okJson({'ok': true}) : errJson(401, 'UNAUTHORIZED', 'expired'));
      final refresh = FakeAdapter((o) async {
        await Future<void>.delayed(const Duration(milliseconds: 30));
        return okJson({'accessToken': 'new', 'refreshToken': 'r2'});
      });
      final c = client(api, tokens, refresh: refresh);
      final results = await Future.wait([c.get<dynamic>('/a'), c.get<dynamic>('/b'), c.get<dynamic>('/c'), c.get<dynamic>('/d')]);
      expect(results, hasLength(4));
      expect(refresh.calls, hasLength(1));
    });

    test('a rejected refresh token ends the session: tokens cleared and callback fired', () async {
      final tokens = MemoryTokenStore(refresh: 'bad')..save(accessToken: 'old');
      var expired = 0;
      final api = FakeAdapter((_) => errJson(401, 'UNAUTHORIZED', 'expired'));
      final refresh = FakeAdapter((_) => errJson(401, 'UNAUTHORIZED', 'Session revoked: refresh token reuse detected'));
      final c = client(api, tokens, refresh: refresh)..onSessionExpired = () => expired++;
      await expectLater(c.get<dynamic>('/me'), throwsA(isA<AppException>().having((e) => e.isUnauthorized, '401', true)));
      expect(expired, 1);
      expect(tokens.accessToken, isNull);
      expect(await tokens.readRefreshToken(), isNull);
    });

    test('a network failure during refresh keeps the session so the user can simply retry', () async {
      final tokens = MemoryTokenStore(refresh: 'r1')..save(accessToken: 'old');
      var expired = 0;
      final api = FakeAdapter((_) => errJson(401, 'UNAUTHORIZED', 'expired'));
      final refresh = FakeAdapter((o) => throw DioException.connectionError(requestOptions: o, reason: 'offline'));
      final c = client(api, tokens, refresh: refresh)..onSessionExpired = () => expired++;
      await expectLater(c.get<dynamic>('/me'), throwsA(isA<AppException>()));
      expect(expired, 0);
      expect(await tokens.readRefreshToken(), 'r1');
    });

    test('with no refresh token at all the session is reported expired', () async {
      var expired = 0;
      final c = client(FakeAdapter((_) => errJson(401, 'UNAUTHORIZED', 'x')), MemoryTokenStore())..onSessionExpired = () => expired++;
      await expectLater(c.get<dynamic>('/me'), throwsA(isA<AppException>()));
      expect(expired, 1);
    });

    test('auth endpoints are never auto-refreshed (a wrong password must not trigger a refresh loop)', () async {
      final tokens = MemoryTokenStore(refresh: 'r1');
      final refresh = FakeAdapter((_) => okJson({'accessToken': 'x'}));
      final c = client(FakeAdapter((_) => errJson(401, 'UNAUTHORIZED', 'bad token')), tokens, refresh: refresh);
      await expectLater(c.post<dynamic>('/auth/login', body: {}), throwsA(isA<AppException>()));
      expect(refresh.calls, isEmpty);
    });
  });
}
