import 'package:equatable/equatable.dart';

import '../../authentication/domain/auth.dart';
import '../../music/domain/entities.dart';

class NotificationItem extends Equatable {
  const NotificationItem({required this.id, required this.type, required this.title, required this.read, required this.createdAt, this.body, this.data = const {}});
  final String id;
  final String type; // follower | collaboration | new_release | recommendation | system …
  final String title;
  final String? body;
  final Map<String, String> data;
  final bool read;
  final DateTime createdAt;

  NotificationItem asRead() => NotificationItem(id: id, type: type, title: title, body: body, data: data, read: true, createdAt: createdAt);

  @override
  List<Object?> get props => [id, type, title, body, data, read, createdAt];
}

abstract class NotificationRepository {
  Future<Paged<NotificationItem>> list({String? cursor, int limit = 20});
  Future<int> unreadCount();
  Future<void> markRead(String id);
  Future<void> markAllRead();
  Future<NotificationPrefs> setPrefs(NotificationPrefs prefs);
  Future<void> registerDevice({required String deviceId, required String platform, required String fcmToken, String? name});
  Future<void> unregisterDevice(String deviceId);
}

/// Where a tapped notification should take the user. Pure so it can be tested; unknown shapes go to the inbox.
String routeForNotification(String type, Map<String, String> data) {
  final room = data['roomCode'];
  if (room != null && RegExp(r'^[A-Z2-9]{6}$').hasMatch(room)) return '/room/$room';
  final user = data['userId'];
  if (type == 'follower' && user != null && RegExp(r'^[a-f\d]{24}$', caseSensitive: false).hasMatch(user)) return '/user/$user';
  final playlist = data['playlistId'];
  if (playlist != null && RegExp(r'^[a-f\d]{24}$', caseSensitive: false).hasMatch(playlist)) return '/playlist/$playlist';
  final album = data['albumId'];
  if (album != null && RegExp(r'^[a-f\d]{24}$', caseSensitive: false).hasMatch(album)) return '/album/$album';
  return '/notifications';
}

/// Registers this device for push, when the platform and build support it.
abstract class PushService {
  bool get available;
  /// Why push is unavailable (shown to the user); null when it is available.
  String? get unavailableReason;
  /// A push arrived while the app was open.
  Stream<void> get messages;
  /// The user tapped a push: the in-app route to open.
  Stream<String> get openedRoutes;
  /// Ask permission, fetch the token and register it with the backend. Returns whether push is now active.
  Future<bool> enable();
  Future<void> disable();
  /// A push that launched the app from a terminated state, if any.
  Future<String?> launchRoute();
}

class NoPushService implements PushService {
  const NoPushService(this.reason);
  final String reason;
  @override
  bool get available => false;
  @override
  String? get unavailableReason => reason;
  @override
  Stream<void> get messages => const Stream.empty();
  @override
  Stream<String> get openedRoutes => const Stream.empty();
  @override
  Future<bool> enable() async => false;
  @override
  Future<void> disable() async {}
  @override
  Future<String?> launchRoute() async => null;
}
