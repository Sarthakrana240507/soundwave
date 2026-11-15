import 'package:equatable/equatable.dart';

import '../../music/domain/entities.dart';

/// What the signed-in user may do with a playlist. Computed by the server; the client only reflects it.
enum PlaylistRole { owner, editor, viewer, pub, none }

PlaylistRole roleFrom(String? s) => switch (s) {
  'owner' => PlaylistRole.owner,
  'editor' => PlaylistRole.editor,
  'viewer' => PlaylistRole.viewer,
  'public' => PlaylistRole.pub,
  _ => PlaylistRole.none,
};

class PlaylistBrief extends Equatable {
  const PlaylistBrief({
    required this.id,
    required this.name,
    required this.version,
    this.description,
    this.coverUrl,
    this.ownerName,
    this.visibility = 'private',
    this.collaborative = false,
    this.trackCount = 0,
    this.role = PlaylistRole.none,
  });
  final String id;
  final String name;
  final String? description;
  final String? coverUrl;
  final String? ownerName;
  final String visibility;
  final bool collaborative;
  final int trackCount;
  final int version;
  final PlaylistRole role;

  bool get canEdit => role == PlaylistRole.owner || role == PlaylistRole.editor;
  bool get isOwner => role == PlaylistRole.owner;

  @override
  List<Object?> get props => [
    id,
    name,
    description,
    coverUrl,
    visibility,
    collaborative,
    trackCount,
    version,
    role,
  ];
}

class PlaylistDetail extends Equatable {
  const PlaylistDetail({
    required this.brief,
    required this.tracks,
    this.isFollowing = false,
  });
  final PlaylistBrief brief;
  final List<Song> tracks;
  final bool isFollowing;

  PlaylistDetail copyWith({
    PlaylistBrief? brief,
    List<Song>? tracks,
    bool? isFollowing,
  }) => PlaylistDetail(
    brief: brief ?? this.brief,
    tracks: tracks ?? this.tracks,
    isFollowing: isFollowing ?? this.isFollowing,
  );

  @override
  List<Object?> get props => [brief, tracks, isFollowing];
}

class HistoryEntry extends Equatable {
  const HistoryEntry({
    required this.version,
    required this.action,
    this.by,
    this.at,
  });
  final int version;
  final String action;
  final String? by;
  final DateTime? at;
  @override
  List<Object?> get props => [version, action, by, at];
}

/// Result of a write: the playlist's new version (needed for the next conditional write).
class PlaylistWrite extends Equatable {
  const PlaylistWrite(
    this.version,
    this.trackCount, {
    this.skippedDuplicates = 0,
  });
  final int version;
  final int trackCount;
  final int skippedDuplicates;
  @override
  List<Object?> get props => [version, trackCount, skippedDuplicates];
}

abstract class PlaylistRepository {
  Future<Paged<PlaylistBrief>> list({
    String scope = 'mine',
    String? cursor,
    int limit = 30,
  });
  Future<PlaylistBrief> create(
    String name, {
    String? description,
    bool public = false,
  });
  Future<PlaylistDetail> get(String id);
  Future<PlaylistWrite> rename(
    String id, {
    String? name,
    String? description,
    bool? public,
    int? expectedVersion,
  });
  Future<void> delete(String id);
  Future<PlaylistWrite> addSongs(
    String id,
    List<String> songIds, {
    int? expectedVersion,
  });
  Future<PlaylistWrite> removeSong(
    String id,
    String songId, {
    int? expectedVersion,
  });
  Future<PlaylistWrite> reorder(
    String id,
    List<String> songIds, {
    int? expectedVersion,
  });
  Future<List<HistoryEntry>> history(String id);
  Future<PlaylistBrief> duplicate(String id);
  Future<bool> setFollowed(String id, bool follow);
}
