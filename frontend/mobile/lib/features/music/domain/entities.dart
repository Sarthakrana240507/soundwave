import 'package:equatable/equatable.dart';

class ArtistBrief extends Equatable {
  const ArtistBrief({required this.id, required this.name, this.imageUrl, this.verified = false});
  final String id;
  final String name;
  final String? imageUrl;
  final bool verified;
  @override
  List<Object?> get props => [id, name, imageUrl, verified];
}

class LyricLine extends Equatable {
  const LyricLine(this.timeMs, this.text);
  final int timeMs;
  final String text;
  @override
  List<Object?> get props => [timeMs, text];
}

class Song extends Equatable {
  const Song({
    required this.id, required this.title, required this.durationSec, this.artist, this.albumId, this.albumTitle, this.coverUrl,
    this.explicit = false, this.premiumOnly = false, this.playCount = 0, this.lyrics = const [], this.genreIds = const [],
  });
  final String id;
  final String title;
  final ArtistBrief? artist;
  final String? albumId;
  final String? albumTitle;
  final String? coverUrl;
  final int durationSec;
  final bool explicit;
  final bool premiumOnly;
  final int playCount;
  final List<LyricLine> lyrics;
  final List<String> genreIds;

  String get artistName => artist?.name ?? 'Unknown artist';

  @override
  List<Object?> get props => [id, title, artist, albumId, coverUrl, durationSec, explicit, premiumOnly];
}

class Album extends Equatable {
  const Album({required this.id, required this.title, required this.releaseDate, this.artist, this.coverUrl, this.trackCount = 0, this.durationSec = 0, this.type = 'album', this.tracks = const []});
  final String id;
  final String title;
  final ArtistBrief? artist;
  final String? coverUrl;
  final DateTime releaseDate;
  final int trackCount;
  final int durationSec;
  final String type;
  final List<Song> tracks;
  @override
  List<Object?> get props => [id, title, artist, coverUrl, releaseDate, trackCount, tracks];
}

class Artist extends Equatable {
  const Artist({required this.id, required this.name, this.bio, this.imageUrl, this.verified = false, this.followerCount = 0, this.monthlyListeners = 0, this.isFollowing = false, this.popularSongs = const [], this.albums = const []});
  final String id;
  final String name;
  final String? bio;
  final String? imageUrl;
  final bool verified;
  final int followerCount;
  final int monthlyListeners;
  final bool isFollowing;
  final List<Song> popularSongs;
  final List<Album> albums;
  Artist copyWith({bool? isFollowing, int? followerCount}) => Artist(id: id, name: name, bio: bio, imageUrl: imageUrl, verified: verified, followerCount: followerCount ?? this.followerCount, monthlyListeners: monthlyListeners, isFollowing: isFollowing ?? this.isFollowing, popularSongs: popularSongs, albums: albums);
  @override
  List<Object?> get props => [id, name, bio, imageUrl, verified, followerCount, monthlyListeners, isFollowing, popularSongs, albums];
}

class Genre extends Equatable {
  const Genre({required this.id, required this.name, this.color});
  final String id;
  final String name;
  final String? color;
  @override
  List<Object?> get props => [id, name, color];
}

class Paged<T> extends Equatable {
  const Paged(this.items, this.nextCursor);
  final List<T> items;
  final String? nextCursor;
  bool get hasMore => nextCursor != null;
  @override
  List<Object?> get props => [items, nextCursor];
}

class Recommendation extends Equatable {
  const Recommendation(this.song, this.reasons);
  final Song song;
  final List<String> reasons;
  @override
  List<Object?> get props => [song, reasons];
}

class DailyMix extends Equatable {
  const DailyMix(this.id, this.name, this.songs);
  final String id;
  final String name;
  final List<Song> songs;
  @override
  List<Object?> get props => [id, name, songs];
}

class RecentPlay extends Equatable {
  const RecentPlay(this.song, this.resumeAtSec);
  final Song song;
  final int? resumeAtSec;
  @override
  List<Object?> get props => [song, resumeAtSec];
}

class SearchResults extends Equatable {
  const SearchResults({this.songs = const [], this.artists = const [], this.albums = const [], this.genres = const []});
  final List<Song> songs;
  final List<ArtistBrief> artists;
  final List<Album> albums;
  final List<Genre> genres;
  bool get isEmpty => songs.isEmpty && artists.isEmpty && albums.isEmpty && genres.isEmpty;
  @override
  List<Object?> get props => [songs, artists, albums, genres];
}

class Suggestion extends Equatable {
  const Suggestion(this.text, this.kind);
  final String text;
  final String kind;
  @override
  List<Object?> get props => [text, kind];
}
