import 'package:equatable/equatable.dart';

import '../../music/domain/entities.dart';

class RoomSong extends Equatable {
  const RoomSong({required this.id, required this.title, required this.durationSec, this.artist, this.coverUrl});
  final String id;
  final String title;
  final String? artist;
  final int durationSec;
  final String? coverUrl;

  /// The audio engine plays [Song]s; a room song is the same track with less metadata.
  Song toSong() => Song(id: id, title: title, durationSec: durationSec, coverUrl: coverUrl, artist: ArtistBrief(id: '', name: artist ?? 'Unknown artist'));

  @override
  List<Object?> get props => [id, title, artist, durationSec, coverUrl];
}

class RoomPlayback extends Equatable {
  const RoomPlayback({this.song, this.isPlaying = false, this.positionMs = 0, required this.updatedAtServerMs, this.revision = 0});
  final RoomSong? song;
  final bool isPlaying;
  final int positionMs;
  /// When the server recorded [positionMs] (server clock, epoch ms). Position "now" is derived from it.
  final int updatedAtServerMs;
  final int revision;

  /// Where playback should be at [serverNowMs]: the stored position plus elapsed time while playing.
  int targetMs(int serverNowMs) => isPlaying ? positionMs + (serverNowMs - updatedAtServerMs).clamp(0, 1 << 40) : positionMs;

  @override
  List<Object?> get props => [song, isPlaying, positionMs, updatedAtServerMs, revision];
}

class RoomQueueItem extends Equatable {
  const RoomQueueItem({required this.index, required this.song, required this.addedBy});
  final int index;
  final RoomSong? song; // null when the song was removed from the catalogue
  final String addedBy;
  @override
  List<Object?> get props => [index, song, addedBy];
}

class RoomParticipant extends Equatable {
  const RoomParticipant({required this.userId, required this.displayName, required this.role, required this.online, this.avatarUrl});
  final String userId;
  final String displayName;
  final String role;
  final bool online;
  final String? avatarUrl;
  @override
  List<Object?> get props => [userId, displayName, role, online, avatarUrl];
}

class RoomSnapshot extends Equatable {
  const RoomSnapshot({required this.code, required this.name, required this.hostId, required this.hostName, required this.playback, this.queue = const [], this.participants = const [], this.open = true});
  final String code;
  final String name;
  final String hostId;
  final String? hostName;
  final RoomPlayback playback;
  final List<RoomQueueItem> queue;
  final List<RoomParticipant> participants;
  final bool open;

  List<RoomParticipant> get online => participants.where((p) => p.online).toList();

  RoomSnapshot withParticipants(List<RoomParticipant> p) => RoomSnapshot(code: code, name: name, hostId: hostId, hostName: hostName, playback: playback, queue: queue, participants: p, open: open);

  @override
  List<Object?> get props => [code, name, hostId, hostName, playback, queue, participants, open];
}

class RoomBrief extends Equatable {
  const RoomBrief({required this.code, required this.name, required this.isHost});
  final String code;
  final String name;
  final bool isHost;
  @override
  List<Object?> get props => [code, name, isHost];
}

sealed class RoomControl {
  const RoomControl();
}

class RoomPlay extends RoomControl {
  const RoomPlay({this.positionMs});
  final int? positionMs;
}

class RoomPause extends RoomControl {
  const RoomPause({this.positionMs});
  final int? positionMs;
}

class RoomSeek extends RoomControl {
  const RoomSeek(this.positionMs);
  final int positionMs;
}

class RoomNext extends RoomControl {
  const RoomNext();
}

class RoomTrack extends RoomControl {
  const RoomTrack(this.songId);
  final String songId;
}

/// Everything the room feature needs from the network. The real one is REST + Socket.IO; tests use a fake.
abstract class RoomGateway {
  bool get isConnected;
  Stream<bool> get connection;
  Stream<RoomSnapshot> get states;
  Stream<List<RoomParticipant>> get participants;
  Stream<String> get closed;

  void connect();
  void disconnect();

  /// Server clock (epoch ms) via the socket's `time:sync`.
  Future<int> serverTime();

  Future<RoomSnapshot> join(String code);
  Future<void> leave(String code);
  Future<void> control(String code, RoomControl c);
  Future<void> queueAdd(String code, String songId);
  Future<void> queueRemove(String code, int index);

  Future<List<RoomBrief>> mine();
  Future<RoomSnapshot> create(String name);
  Future<void> close(String code);
}
