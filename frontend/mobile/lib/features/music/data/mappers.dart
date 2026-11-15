import '../domain/entities.dart';

typedef Json = Map<String, dynamic>;

ArtistBrief artistBriefFrom(Json j) => ArtistBrief(id: j['id'] as String, name: j['name'] as String, imageUrl: j['imageUrl'] as String?, verified: j['verified'] as bool? ?? false);

Song songFrom(Json j) {
  final album = j['album'] as Json?;
  return Song(
    id: j['id'] as String,
    title: j['title'] as String,
    artist: j['artist'] is Json ? artistBriefFrom(j['artist'] as Json) : null,
    albumId: album?['id'] as String?,
    albumTitle: album?['title'] as String?,
    coverUrl: (j['coverUrl'] ?? album?['coverUrl']) as String?,
    durationSec: (j['durationSec'] as num?)?.toInt() ?? 0,
    explicit: j['explicit'] as bool? ?? false,
    premiumOnly: j['premiumOnly'] as bool? ?? false,
    playCount: (j['playCount'] as num?)?.toInt() ?? 0,
    genreIds: ((j['genreIds'] as List?) ?? const []).cast<String>(),
    lyrics: ((j['lyrics'] as List?) ?? const []).map((l) => LyricLine((l['timeMs'] as num).toInt(), l['text'] as String)).toList(),
  );
}

/// Persistable form (queue restore). Mirrors the API shape so [songFrom] can read it back.
Json songToJson(Song s) => {
      'id': s.id, 'title': s.title, 'durationSec': s.durationSec, 'explicit': s.explicit, 'premiumOnly': s.premiumOnly, 'coverUrl': s.coverUrl, 'genreIds': s.genreIds,
      'artist': s.artist == null ? null : {'id': s.artist!.id, 'name': s.artist!.name, 'imageUrl': s.artist!.imageUrl, 'verified': s.artist!.verified},
      'album': s.albumId == null ? null : {'id': s.albumId, 'title': s.albumTitle, 'coverUrl': s.coverUrl},
    };

Album albumFrom(Json j) => Album(
      id: j['id'] as String,
      title: j['title'] as String,
      artist: j['artist'] is Json ? artistBriefFrom(j['artist'] as Json) : null,
      coverUrl: j['coverUrl'] as String?,
      releaseDate: DateTime.tryParse(j['releaseDate'] as String? ?? '') ?? DateTime.fromMillisecondsSinceEpoch(0),
      trackCount: (j['trackCount'] as num?)?.toInt() ?? 0,
      durationSec: (j['durationSec'] as num?)?.toInt() ?? 0,
      type: j['type'] as String? ?? 'album',
      tracks: ((j['tracks'] as List?) ?? const []).map((t) => songFrom(t as Json)).toList(),
    );

Artist artistFrom(Json j) => Artist(
      id: j['id'] as String,
      name: j['name'] as String,
      bio: j['bio'] as String?,
      imageUrl: j['imageUrl'] as String?,
      verified: j['verified'] as bool? ?? false,
      followerCount: (j['followerCount'] as num?)?.toInt() ?? 0,
      monthlyListeners: (j['monthlyListeners'] as num?)?.toInt() ?? 0,
      isFollowing: j['isFollowing'] as bool? ?? false,
      popularSongs: ((j['popularSongs'] as List?) ?? const []).map((s) => songFrom(s as Json)).toList(),
      albums: ((j['albums'] as List?) ?? const []).map((a) => albumFrom(a as Json)).toList(),
    );

Genre genreFrom(Json j) => Genre(id: j['id'] as String, name: j['name'] as String, color: j['color'] as String?);
