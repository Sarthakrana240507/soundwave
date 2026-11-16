import 'dart:async';

// The backend sends with FCM *registration tokens* (firebase-admin). firebase_messaging 17 deprecates getToken/onTokenRefresh in favour of
// register()/onRegistered, which yield a Firebase Installation ID for a different "direct-send" mechanism that the backend does not use.
// Until the backend sends to installation IDs, the registration-token API is the correct one. Do not migrate without changing the server.
// ignore_for_file: deprecated_member_use
import 'package:firebase_messaging/firebase_messaging.dart';

import '../domain/notifications.dart';

/// FCM-backed push. Needs a configured Firebase project (it is only constructed when Firebase initialised) and, on iOS, an
/// APNs key uploaded to Firebase. Neither can be verified without those credentials — see the README.
class FirebasePushService implements PushService {
  FirebasePushService({required NotificationRepository repo, required String deviceId, required String platform, String? deviceName, FirebaseMessaging? messaging})
      : _repo = repo, _deviceId = deviceId, _platform = platform, _name = deviceName, _fcm = messaging ?? FirebaseMessaging.instance;

  final NotificationRepository _repo;
  final String _deviceId;
  final String _platform;
  final String? _name;
  final FirebaseMessaging _fcm;
  final _messages = StreamController<void>.broadcast();
  final _opened = StreamController<String>.broadcast();
  final _subs = <StreamSubscription<Object?>>[];

  @override
  bool get available => true;
  @override
  String? get unavailableReason => null;
  @override
  Stream<void> get messages => _messages.stream;
  @override
  Stream<String> get openedRoutes => _opened.stream;

  static String _route(RemoteMessage m) =>
      routeForNotification((m.data['type'] ?? 'system').toString(), {for (final e in m.data.entries) e.key: e.value.toString()});

  @override
  Future<bool> enable() async {
    final perm = await _fcm.requestPermission();
    if (perm.authorizationStatus == AuthorizationStatus.denied) return false;
    final token = await _fcm.getToken();
    if (token == null) return false;
    await _repo.registerDevice(deviceId: _deviceId, platform: _platform, fcmToken: token, name: _name);
    if (_subs.isEmpty) {
      _subs
        // Tokens rotate; the server must always hold the current one or pushes silently stop.
        ..add(_fcm.onTokenRefresh.listen((t) => _repo.registerDevice(deviceId: _deviceId, platform: _platform, fcmToken: t, name: _name).catchError((_) {})))
        ..add(FirebaseMessaging.onMessage.listen((_) => _messages.add(null)))
        ..add(FirebaseMessaging.onMessageOpenedApp.listen((m) => _opened.add(_route(m))));
    }
    return true;
  }

  @override
  Future<void> disable() async {
    for (final s in _subs) {
      await s.cancel();
    }
    _subs.clear();
    await _repo.unregisterDevice(_deviceId);
    await _fcm.deleteToken();
  }

  @override
  Future<String?> launchRoute() async {
    final m = await _fcm.getInitialMessage();
    return m == null ? null : _route(m);
  }
}
