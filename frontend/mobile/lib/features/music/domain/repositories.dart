import 'entities.dart';

enum SongSort { newest, popular }

abstract class CatalogRepository {
  Future<Paged<Song>> songs({SongSort sort = SongSort.newest, String? genreId, String? cursor, int limit = 20});
  Future<Paged<Album>> albums({String? cursor, int limit = 20});
  Future<Paged<Artist>> artists({String? cursor, int limit = 20});
  Future<List<Genre>> genres();
  Future<Album> album(String id);
  Future<Artist> artist(String id);
  Future<Song> song(String id);
  Future<bool> setArtistFollowed(String id, bool follow);

  /// Short-lived signed URL for streaming (authorised server-side; premium gating and moderation apply).
  ///
  /// [skip] marks a link requested because the user pressed Next: free plans have an hourly allowance, so the server may answer
  /// 429 `SKIP_LIMIT_REACHED`.
  Future<Uri> streamUrl(String songId, {bool skip = false});
}

abstract class DiscoveryRepository {
  Future<List<Recommendation>> recommendations({int limit = 20});
  Future<List<DailyMix>> dailyMixes();
  Future<List<RecentPlay>> recentlyPlayed();
}

abstract class SearchRepository {
  Future<SearchResults> searchAll(String query, {bool save = false});
  Future<Paged<Song>> searchSongs(String query, {String? cursor, int limit = 20});
  Future<List<Suggestion>> suggestions(String query);
  Future<List<String>> recentSearches();
  Future<void> clearRecentSearches();
  Future<List<String>> trending();
}

abstract class LibraryRepository {
  Future<Set<String>> likedSongIds();
  Future<Paged<Song>> likedSongs({String? cursor, int limit = 30});
  Future<void> setLiked(String songId, bool liked);
}

class ListenEvent {
  const ListenEvent({required this.songId, required this.listenedSec, required this.completed, required this.skipped, required this.positionSec, required this.source, required this.clientEventId});
  final String songId;
  final int listenedSec;
  final bool completed;
  final bool skipped;
  final int positionSec;
  final String source;
  final String clientEventId;
}

abstract class HistoryRepository {
  Future<void> record(ListenEvent e);
}
