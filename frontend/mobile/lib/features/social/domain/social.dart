import 'package:equatable/equatable.dart';

import '../../music/domain/entities.dart';
import '../../playlist/domain/playlist.dart';

class PublicUser extends Equatable {
  const PublicUser({required this.id, required this.displayName, this.username, this.avatarUrl, this.followerCount});
  final String id;
  final String displayName;
  final String? username;
  final String? avatarUrl;
  final int? followerCount;
  @override
  List<Object?> get props => [id, displayName, username, avatarUrl, followerCount];
}

class Profile extends Equatable {
  const Profile({required this.user, required this.isSelf, required this.isFollowing, required this.locked, this.bio, this.followerCount = 0, this.followingCount = 0});
  final PublicUser user;
  final bool isSelf;
  final bool isFollowing;
  /// Private profile viewed by someone who doesn't follow them: only name/avatar are visible.
  final bool locked;
  final String? bio;
  final int followerCount;
  final int followingCount;

  Profile copyWith({bool? isFollowing, int? followerCount}) =>
      Profile(user: user, isSelf: isSelf, isFollowing: isFollowing ?? this.isFollowing, locked: locked, bio: bio, followerCount: followerCount ?? this.followerCount, followingCount: followingCount);

  @override
  List<Object?> get props => [user, isSelf, isFollowing, locked, bio, followerCount, followingCount];
}

class ActivityTarget extends Equatable {
  const ActivityTarget({required this.type, required this.id, required this.title, this.subtitle});
  final String type; // song | album | artist | playlist | user
  final String id;
  final String title;
  final String? subtitle;
  @override
  List<Object?> get props => [type, id, title, subtitle];
}

class ActivityItem extends Equatable {
  const ActivityItem({required this.id, required this.type, required this.at, required this.user, required this.target});
  final String id;
  final String type; // played | liked | followed | created_playlist | joined_room …
  final DateTime at;
  final PublicUser user;
  final ActivityTarget target;

  @override
  List<Object?> get props => [id, type, at, user, target];
}

abstract class SocialRepository {
  Future<Paged<ActivityItem>> feed({String? cursor, int limit = 20});
  Future<Profile> profile(String userId);
  Future<List<PlaylistBrief>> publicPlaylists(String userId);
  Future<Paged<ActivityItem>> activity(String userId, {String? cursor, int limit = 20});
  Future<bool> setFollowed(String userId, bool follow);
  Future<List<PublicUser>> searchUsers(String query);
}
