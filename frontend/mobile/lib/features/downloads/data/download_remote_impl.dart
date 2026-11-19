import '../../../core/network/api_client.dart';
import '../domain/downloads.dart';

typedef _Json = Map<String, dynamic>;

class DownloadRemoteImpl implements DownloadRemote {
  DownloadRemoteImpl(this._api);
  final ApiClient _api;

  @override
  Future<List<AuthorizedDownload>> authorize(DownloadTarget target, {required String deviceId, String quality = 'normal'}) async {
    final d = (await _api.post<_Json>('/downloads', body: {
      'target': {'type': target.type, 'id': target.id},
      'deviceId': deviceId,
      'quality': quality,
    })).data;
    return [
      for (final i in (d['items'] as List))
        AuthorizedDownload(
          downloadId: (i as _Json)['downloadId'] as String,
          songId: i['songId'] as String,
          url: rebaseToApi(Uri.parse(i['url'] as String)),
          urlExpiresAt: DateTime.parse(i['urlExpiresAt'] as String),
          licenseExpiresAt: DateTime.parse(i['licenseExpiresAt'] as String),
          sizeBytes: (i['sizeBytes'] as num?)?.toInt(),
        ),
    ];
  }

  @override
  Future<void> complete(String downloadId, int sizeBytes) async => _api.post<dynamic>('/downloads/$downloadId/complete', body: {'sizeBytes': sizeBytes});

  @override
  Future<List<SyncDecision>> sync(String deviceId) async => [
        for (final r in ((await _api.post<List<dynamic>>('/downloads/sync', body: {'deviceId': deviceId})).data))
          SyncDecision(
            downloadId: (r as _Json)['id'] as String,
            songId: r['songId'] as String,
            keep: r['action'] == 'keep',
            licenseExpiresAt: DateTime.tryParse(r['licenseExpiresAt'] as String? ?? ''),
          ),
      ];

  @override
  Future<void> remove(String downloadId) async => _api.delete<dynamic>('/downloads/$downloadId');

  @override
  Future<void> removeAll(String deviceId) async => _api.delete<dynamic>('/downloads', query: {'deviceId': deviceId});
}
