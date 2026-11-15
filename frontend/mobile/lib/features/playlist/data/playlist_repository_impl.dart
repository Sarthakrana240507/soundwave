import '../../../core/network/api_client.dart';
import '../../music/data/mappers.dart';
import '../../music/domain/entities.dart';
import '../domain/playlist.dart';

PlaylistBrief briefFrom(Json j) => PlaylistBrief(
  id: j['id'] as String,
  name: j['name'] as String,
  description: j['description'] as String?,
  coverUrl: j['coverUrl'] as String?,
  ownerName: (j['owner'] as Json?)?['displayName'] as String?,
  visibility: j['visibility'] as String? ?? 'private',
  collaborative: j['collaborative'] as bool? ?? false,
  trackCount: (j['trackCount'] as num?)?.toInt() ?? 0,
  version: (j['version'] as num?)?.toInt() ?? 1,
  role: roleFrom(j['role'] as String?),
);

PlaylistWrite _write(Json j) => PlaylistWrite(
  (j['version'] as num).toInt(),
  (j['trackCount'] as num?)?.toInt() ?? 0,
  skippedDuplicates: ((j['skippedDuplicates'] as List?) ?? const []).length,
);

class PlaylistRepositoryImpl implements PlaylistRepository {
  PlaylistRepositoryImpl(this._api);
  final ApiClient _api;

  @override
  Future<Paged<PlaylistBrief>> list({
    String scope = 'mine',
    String? cursor,
    int limit = 30,
  }) async {
    final r = await _api.get<dynamic>(
      '/playlists',
      query: {'scope': scope, 'cursor': cursor, 'limit': limit},
    );
    return Paged(
      (r.data as List).map((e) => briefFrom(e as Json)).toList(),
      r.nextCursor,
    );
  }

  @override
  Future<PlaylistBrief> create(
    String name, {
    String? description,
    bool public = false,
  }) async => briefFrom(
    (await _api.post<Json>(
      '/playlists',
      body: {
        'name': name,
        if (description != null && description.isNotEmpty)
          'description': description,
        'visibility': public ? 'public' : 'private',
      },
    )).data,
  );

  @override
  Future<PlaylistDetail> get(String id) async {
    final j = (await _api.get<Json>('/playlists/$id')).data;
    return PlaylistDetail(
      brief: briefFrom(j),
      tracks: ((j['tracks'] as List?) ?? const [])
          .map((t) => songFrom(t as Json))
          .toList(),
      isFollowing: j['isFollowing'] as bool? ?? false,
    );
  }

  @override
  Future<PlaylistWrite> rename(
    String id, {
    String? name,
    String? description,
    bool? public,
    int? expectedVersion,
  }) async => _write(
    (await _api.patch<Json>(
      '/playlists/$id',
      body: {
        'name': ?name,
        'description': ?description,
        if (public != null) 'visibility': public ? 'public' : 'private',
        'expectedVersion': ?expectedVersion,
      },
    )).data,
  );

  @override
  Future<void> delete(String id) async =>
      _api.delete<dynamic>('/playlists/$id');

  @override
  Future<PlaylistWrite> addSongs(
    String id,
    List<String> songIds, {
    int? expectedVersion,
  }) async => _write(
    (await _api.post<Json>(
      '/playlists/$id/songs',
      body: {'songIds': songIds, 'expectedVersion': ?expectedVersion},
    )).data,
  );

  @override
  Future<PlaylistWrite> removeSong(
    String id,
    String songId, {
    int? expectedVersion,
  }) async => _write(
    (await _api.delete<Json>(
      '/playlists/$id/songs/$songId',
      query: {'expectedVersion': ?expectedVersion},
    )).data,
  );

  @override
  Future<PlaylistWrite> reorder(
    String id,
    List<String> songIds, {
    int? expectedVersion,
  }) async => _write(
    (await _api.patch<Json>(
      '/playlists/$id/songs/order',
      body: {'songIds': songIds, 'expectedVersion': ?expectedVersion},
    )).data,
  );

  @override
  Future<List<HistoryEntry>> history(String id) async =>
      ((await _api.get<List<dynamic>>('/playlists/$id/history')).data)
          .map(
            (h) => HistoryEntry(
              version: ((h as Json)['version'] as num).toInt(),
              action: h['action'] as String,
              by: (h['by'] as Json?)?['displayName'] as String?,
              at: DateTime.tryParse(h['at'] as String? ?? ''),
            ),
          )
          .toList();

  @override
  Future<PlaylistBrief> duplicate(String id) async =>
      briefFrom((await _api.post<Json>('/playlists/$id/duplicate')).data);

  @override
  Future<bool> setFollowed(String id, bool follow) async {
    await (follow
        ? _api.post<Json>('/playlists/$id/follow')
        : _api.delete<Json>('/playlists/$id/follow'));
    return follow;
  }
}
