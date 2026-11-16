import '../../../core/network/api_client.dart';
import '../../authentication/domain/auth.dart';
import '../../music/domain/entities.dart';
import '../domain/notifications.dart';


NotificationItem notificationFrom(Map<String, dynamic> j) => NotificationItem(
      id: j['id'] as String,
      type: j['type'] as String? ?? 'system',
      title: j['title'] as String? ?? '',
      body: j['body'] as String?,
      // The server stores arbitrary data; only keep string values (that is all routing needs).
      data: {for (final e in ((j['data'] as Map?) ?? const {}).entries) if (e.value is String) e.key.toString(): e.value as String},
      read: j['read'] as bool? ?? false,
      createdAt: DateTime.tryParse(j['createdAt'] as String? ?? '') ?? DateTime.fromMillisecondsSinceEpoch(0),
    );

class NotificationRepositoryImpl implements NotificationRepository {
  NotificationRepositoryImpl(this._api);
  final ApiClient _api;

  @override
  Future<Paged<NotificationItem>> list({String? cursor, int limit = 20}) async {
    final r = await _api.get<dynamic>('/notifications', query: {'cursor': cursor, 'limit': limit});
    return Paged((r.data as List).map((e) => notificationFrom(e as Map<String, dynamic>)).toList(), r.nextCursor);
  }

  @override
  Future<int> unreadCount() async {
    final d = (await _api.get<dynamic>('/notifications/unread-count')).data;
    return d is Map ? ((d['count'] ?? d['unread'] ?? 0) as num).toInt() : (d as num).toInt();
  }

  @override
  Future<void> markRead(String id) async {
    await _api.patch<dynamic>('/notifications/$id/read');
  }

  @override
  Future<void> markAllRead() async {
    await _api.patch<dynamic>('/notifications/read-all');
  }

  @override
  Future<NotificationPrefs> setPrefs(NotificationPrefs prefs) async =>
      NotificationPrefs.fromJson((await _api.patch<Map<String, dynamic>>('/notifications/preferences', body: prefs.toJson())).data);

  @override
  Future<void> registerDevice({required String deviceId, required String platform, required String fcmToken, String? name}) async {
    await _api.put<dynamic>('/notifications/devices', body: {'deviceId': deviceId, 'platform': platform, 'fcmToken': fcmToken, 'name': ?name});
  }

  @override
  Future<void> unregisterDevice(String deviceId) async {
    await _api.delete<dynamic>('/notifications/devices/$deviceId');
  }
}
