import '../../../core/network/api_client.dart';
import '../domain/entities.dart';
import '../domain/repositories.dart';
import 'mappers.dart';

Paged<T> _page<T>(ApiResponse<dynamic> r, T Function(Json) f) => Paged((r.data as List).map((e) => f(e as Json)).toList(), r.nextCursor);

class CatalogRepositoryImpl implements CatalogRepository {
  CatalogRepositoryImpl(this._api);
  final ApiClient _api;

  @override
  Future<Paged<Song>> songs({SongSort sort = SongSort.newest, String? genreId, String? cursor, int limit = 20}) async =>
      _page(await _api.get<dynamic>('/songs', query: {'sort': sort == SongSort.popular ? 'popular' : 'new', 'genreId': genreId, 'cursor': cursor, 'limit': limit}), songFrom);

  @override
  Future<Paged<Album>> albums({String? cursor, int limit = 20}) async => _page(await _api.get<dynamic>('/albums', query: {'cursor': cursor, 'limit': limit}), albumFrom);

  @override
  Future<Paged<Artist>> artists({String? cursor, int limit = 20}) async => _page(await _api.get<dynamic>('/artists', query: {'cursor': cursor, 'limit': limit}), artistFrom);

  @override
  Future<List<Genre>> genres() async => ((await _api.get<List<dynamic>>('/genres')).data).map((g) => genreFrom(g as Json)).toList();

  @override
  Future<Album> album(String id) async => albumFrom((await _api.get<Json>('/albums/$id')).data);

  @override
  Future<Artist> artist(String id) async => artistFrom((await _api.get<Json>('/artists/$id')).data);

  @override
  Future<Song> song(String id) async => songFrom((await _api.get<Json>('/songs/$id')).data);

  @override
  Future<bool> setArtistFollowed(String id, bool follow) async {
    await (follow ? _api.post<Json>('/artists/$id/follow') : _api.delete<Json>('/artists/$id/follow'));
    return follow;
  }

  @override
  Future<Uri> streamUrl(String songId, {bool skip = false}) async =>
      rebaseToApi(Uri.parse(((await _api.get<Json>('/songs/$songId/stream-url', query: {'reason': skip ? 'skip' : null})).data)['url'] as String));
}

class DiscoveryRepositoryImpl implements DiscoveryRepository {
  DiscoveryRepositoryImpl(this._api);
  final ApiClient _api;
  Map<String, dynamic> get _tz => {'tzOffsetMin': DateTime.now().timeZoneOffset.inMinutes};

  @override
  Future<List<Recommendation>> recommendations({int limit = 20}) async {
    final d = (await _api.get<Json>('/recommendations', query: {'limit': limit, ..._tz})).data;
    return (d['items'] as List).map((i) => Recommendation(songFrom((i as Json)['song'] as Json), ((i['reasons'] as List?) ?? const []).cast<String>())).toList();
  }

  @override
  Future<List<DailyMix>> dailyMixes() async {
    final d = (await _api.get<Json>('/recommendations/daily-mix', query: _tz)).data;
    return (d['mixes'] as List).map((m) => DailyMix((m as Json)['id'] as String, m['name'] as String, (m['items'] as List).map((i) => songFrom((i as Json)['song'] as Json)).toList())).toList();
  }

  @override
  Future<List<RecentPlay>> recentlyPlayed() async =>
      ((await _api.get<List<dynamic>>('/history/recent')).data).map((r) => RecentPlay(songFrom((r as Json)['song'] as Json), (r['resumeAtSec'] as num?)?.toInt())).toList();
}

class SearchRepositoryImpl implements SearchRepository {
  SearchRepositoryImpl(this._api);
  final ApiClient _api;

  @override
  Future<SearchResults> searchAll(String query, {bool save = false}) async {
    final d = (await _api.get<Json>('/search', query: {'q': query, 'type': 'all', 'limit': 6, if (save) 'save': 'true'})).data;
    List<T> l<T>(String k, T Function(Json) f) => ((d[k] as List?) ?? const []).map((e) => f(e as Json)).toList();
    return SearchResults(songs: l('songs', songFrom), artists: l('artists', artistBriefFrom), albums: l('albums', albumFrom), genres: l('genres', genreFrom));
  }

  @override
  Future<Paged<Song>> searchSongs(String query, {String? cursor, int limit = 20}) async {
    final r = await _api.get<Json>('/search', query: {'q': query, 'type': 'song', 'cursor': cursor, 'limit': limit});
    return Paged(((r.data['songs'] as List?) ?? const []).map((e) => songFrom(e as Json)).toList(), r.nextCursor);
  }

  @override
  Future<List<Suggestion>> suggestions(String query) async =>
      ((await _api.get<List<dynamic>>('/search/suggestions', query: {'q': query})).data).map((s) => Suggestion((s as Json)['text'] as String, s['kind'] as String)).toList();

  @override
  Future<List<String>> recentSearches() async => ((await _api.get<List<dynamic>>('/search/recent')).data).cast<String>();

  @override
  Future<void> clearRecentSearches() async {
    await _api.delete<Json>('/search/recent');
  }

  @override
  Future<List<String>> trending() async => ((await _api.get<List<dynamic>>('/search/trending')).data).map((t) => (t as Json)['query'] as String).toList();
}

class LibraryRepositoryImpl implements LibraryRepository {
  LibraryRepositoryImpl(this._api);
  final ApiClient _api;

  @override
  Future<Set<String>> likedSongIds() async {
    final ids = <String>{};
    String? cursor;
    for (var i = 0; i < 40; i++) {
      final r = await _api.get<List<dynamic>>('/library/liked-songs', query: {'limit': 50, 'cursor': cursor});
      ids.addAll(r.data.map((s) => (s as Json)['id'] as String));
      cursor = r.nextCursor;
      if (cursor == null) break;
    }
    return ids;
  }

  @override
  Future<Paged<Song>> likedSongs({String? cursor, int limit = 30}) async => _page(await _api.get<dynamic>('/library/liked-songs', query: {'cursor': cursor, 'limit': limit}), songFrom);

  @override
  Future<void> setLiked(String songId, bool liked) async {
    if (liked) {
      await _api.post<Json>('/library/likes', body: {'targetType': 'song', 'targetId': songId});
    } else {
      await _api.delete<Json>('/library/likes/song/$songId');
    }
  }
}

class HistoryRepositoryImpl implements HistoryRepository {
  HistoryRepositoryImpl(this._api);
  final ApiClient _api;

  @override
  Future<void> record(ListenEvent e) async {
    await _api.post<Json>('/history', body: {
      'songId': e.songId, 'listenedSec': e.listenedSec, 'completed': e.completed, 'skipped': e.skipped,
      'positionSec': e.positionSec, 'source': e.source, 'clientEventId': e.clientEventId,
    });
  }
}
