import '../../../core/network/api_client.dart';
import '../../music/domain/entities.dart';
import '../../playlist/data/playlist_repository_impl.dart';
import '../../playlist/domain/playlist.dart';
import '../domain/social.dart';


PublicUser publicUserFrom(Map<String, dynamic> j) => PublicUser(
      id: j['id'] as String, displayName: j['displayName'] as String? ?? 'Someone', username: j['username'] as String?, avatarUrl: j['avatarUrl'] as String?,
      followerCount: (j['followerCount'] as num?)?.toInt(),
    );

ActivityItem activityFrom(Map<String, dynamic> j) {
  final t = j['target'] as Map<String, dynamic>;
  return ActivityItem(
    id: j['id'] as String,
    type: j['type'] as String,
    at: DateTime.tryParse(j['at'] as String? ?? '') ?? DateTime.fromMillisecondsSinceEpoch(0),
    user: publicUserFrom(j['user'] as Map<String, dynamic>),
    target: ActivityTarget(type: t['type'] as String, id: t['id'] as String, title: t['title'] as String, subtitle: t['subtitle'] as String?),
  );
}

Profile profileFrom(Map<String, dynamic> j) => Profile(
      user: publicUserFrom(j),
      isSelf: j['isSelf'] as bool? ?? false,
      isFollowing: j['isFollowing'] as bool? ?? false,
      locked: j['locked'] as bool? ?? false,
      bio: j['bio'] as String?,
      followerCount: (j['followerCount'] as num?)?.toInt() ?? 0,
      followingCount: (j['followingCount'] as num?)?.toInt() ?? 0,
    );

class SocialRepositoryImpl implements SocialRepository {
  SocialRepositoryImpl(this._api);
  final ApiClient _api;

  Paged<ActivityItem> _page(ApiResponse<dynamic> r) => Paged((r.data as List).map((e) => activityFrom(e as Map<String, dynamic>)).toList(), r.nextCursor);

  @override
  Future<Paged<ActivityItem>> feed({String? cursor, int limit = 20}) async => _page(await _api.get<dynamic>('/social/feed', query: {'cursor': cursor, 'limit': limit}));

  @override
  Future<Profile> profile(String userId) async => profileFrom((await _api.get<Map<String, dynamic>>('/users/$userId')).data);

  @override
  Future<List<PlaylistBrief>> publicPlaylists(String userId) async => [
        for (final p in (await _api.get<List<dynamic>>('/users/$userId/playlists')).data) briefFrom({...(p as Map<String, dynamic>), 'visibility': 'public', 'role': 'public', 'version': 1}),
      ];

  @override
  Future<Paged<ActivityItem>> activity(String userId, {String? cursor, int limit = 20}) async =>
      _page(await _api.get<dynamic>('/users/$userId/activity', query: {'cursor': cursor, 'limit': limit}));

  @override
  Future<bool> setFollowed(String userId, bool follow) async {
    await (follow ? _api.post<Map<String, dynamic>>('/users/$userId/follow') : _api.delete<Map<String, dynamic>>('/users/$userId/follow'));
    return follow;
  }

  @override
  Future<List<PublicUser>> searchUsers(String query) async {
    final d = (await _api.get<Map<String, dynamic>>('/search', query: {'q': query, 'type': 'user', 'limit': 12})).data;
    return ((d['users'] as List?) ?? const []).map((u) => publicUserFrom(u as Map<String, dynamic>)).toList();
  }
}
