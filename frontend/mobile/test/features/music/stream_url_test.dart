import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:soundwave_mobile/core/error/app_exception.dart';
import 'package:soundwave_mobile/core/network/api_client.dart';
import 'package:soundwave_mobile/features/music/data/repositories_impl.dart';

import '../../helpers.dart';

void main() {
  CatalogRepositoryImpl repoFor(FakeAdapter a) => CatalogRepositoryImpl(ApiClient(MemoryTokenStore(), dio: Dio(BaseOptions(baseUrl: 'http://t/api/v1'))..httpClientAdapter = a));

  test('choosing a song asks for a plain stream link; pressing Next marks it as a skip', () async {
    final a = FakeAdapter((_) => okJson({'url': 'http://t/stream?sig=1'}));
    final repo = repoFor(a);
    expect(await repo.streamUrl('s1'), Uri.parse('http://t/stream?sig=1'));
    await repo.streamUrl('s2', skip: true);
    expect(a.calls[0].queryParameters, isEmpty);
    expect(a.calls[1].queryParameters, {'reason': 'skip'});
  });

  test('the hourly skip limit surfaces as a typed error the player can act on', () async {
    final repo = repoFor(FakeAdapter((_) => errJson(429, 'SKIP_LIMIT_REACHED', 'You have used all 6 skips for this hour')));
    await expectLater(repo.streamUrl('s1', skip: true), throwsA(isA<AppException>().having((e) => e.code, 'code', 'SKIP_LIMIT_REACHED').having((e) => e.status, 'status', 429)));
  });
}
