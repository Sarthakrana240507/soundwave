import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:soundwave_mobile/core/error/app_exception.dart';
import 'package:soundwave_mobile/core/network/api_client.dart';
import 'package:soundwave_mobile/features/music/data/repositories_impl.dart';

import '../../helpers.dart';

void main() {
  rebaseTests();
  CatalogRepositoryImpl repoFor(FakeAdapter a) => CatalogRepositoryImpl(ApiClient(MemoryTokenStore(), dio: Dio(BaseOptions(baseUrl: 'http://t/api/v1'))..httpClientAdapter = a));

  test('choosing a song asks for a plain stream link; pressing Next marks it as a skip', () async {
    final a = FakeAdapter((_) => okJson({'url': 'http://t/stream?sig=1'}));
    final repo = repoFor(a);
    final u = await repo.streamUrl('s1');
    expect((u.path, u.query), ('/stream', 'sig=1')); // path and signature are kept (the host is aimed at the configured API)
    await repo.streamUrl('s2', skip: true);
    expect(a.calls[0].queryParameters, isEmpty);
    expect(a.calls[1].queryParameters, {'reason': 'skip'});
  });

  test('the hourly skip limit surfaces as a typed error the player can act on', () async {
    final repo = repoFor(FakeAdapter((_) => errJson(429, 'SKIP_LIMIT_REACHED', 'You have used all 6 skips for this hour')));
    await expectLater(repo.streamUrl('s1', skip: true), throwsA(isA<AppException>().having((e) => e.code, 'code', 'SKIP_LIMIT_REACHED').having((e) => e.status, 'status', 429)));
  });
}

void rebaseTests() {
  group('rebaseToApi', () {
    final api = Uri.parse('http://10.0.2.2:4000');
    test('a link stamped with an address this device cannot reach is aimed at the configured API, keeping path and signature', () {
      final out = rebaseToApi(Uri.parse('http://localhost:4000/api/v1/songs/abc/stream?uid=u&exp=9&sig=zz'), api: api);
      expect(out.toString(), 'http://10.0.2.2:4000/api/v1/songs/abc/stream?uid=u&exp=9&sig=zz');
    });
    test('also fixes the scheme and port (e.g. a proxy that serves https on 443)', () {
      expect(rebaseToApi(Uri.parse('http://internal:4000/p?q=1'), api: Uri.parse('https://api.example.com')).toString(), 'https://api.example.com/p?q=1');
    });
  });
}
