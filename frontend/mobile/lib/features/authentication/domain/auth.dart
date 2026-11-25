import 'package:equatable/equatable.dart';

class NotificationPrefs extends Equatable {
  const NotificationPrefs({
    this.push = true,
    this.email = true,
    this.newRelease = true,
    this.follower = true,
    this.collaboration = true,
    this.recommendation = true,
  });
  final bool push, email, newRelease, follower, collaboration, recommendation;

  factory NotificationPrefs.fromJson(Map<String, dynamic>? j) => NotificationPrefs(
    push: j?['push'] as bool? ?? true,
    email: j?['email'] as bool? ?? true,
    newRelease: j?['newRelease'] as bool? ?? true,
    follower: j?['follower'] as bool? ?? true,
    collaboration: j?['collaboration'] as bool? ?? true,
    recommendation: j?['recommendation'] as bool? ?? true,
  );

  Map<String, bool> toJson() => {
    'push': push,
    'email': email,
    'newRelease': newRelease,
    'follower': follower,
    'collaboration': collaboration,
    'recommendation': recommendation,
  };

  NotificationPrefs copyWith({bool? push, bool? email, bool? newRelease, bool? follower, bool? collaboration, bool? recommendation}) => NotificationPrefs(
    push: push ?? this.push,
    email: email ?? this.email,
    newRelease: newRelease ?? this.newRelease,
    follower: follower ?? this.follower,
    collaboration: collaboration ?? this.collaboration,
    recommendation: recommendation ?? this.recommendation,
  );

  @override
  List<Object?> get props => [push, email, newRelease, follower, collaboration, recommendation];
}

class AppUser extends Equatable {
  const AppUser({
    required this.id,
    required this.email,
    required this.emailVerified,
    required this.displayName,
    required this.role,
    required this.plan,
    this.username,
    this.avatarUrl,
    this.bio,
    this.hideListeningActivity = false,
    this.privateProfile = false,
    this.prefs = const NotificationPrefs(),
  });
  final String id;
  final String email;
  final bool emailVerified;
  final String displayName;
  final String? username;
  final String? avatarUrl;
  final String? bio;
  final String role;
  final String plan;
  final bool hideListeningActivity;
  final bool privateProfile;
  final NotificationPrefs prefs;

  bool get isPremium => plan != 'free';

  factory AppUser.fromJson(Map<String, dynamic> j) {
    final privacy = j['privacy'] as Map<String, dynamic>?;
    return AppUser(
      id: j['id'] as String,
      email: j['email'] as String,
      emailVerified: j['emailVerified'] as bool? ?? false,
      displayName: j['displayName'] as String,
      username: j['username'] as String?,
      avatarUrl: j['avatarUrl'] as String?,
      bio: j['bio'] as String?,
      role: j['role'] as String? ?? 'user',
      plan: j['plan'] as String? ?? 'free',
      hideListeningActivity: privacy?['hideListeningActivity'] as bool? ?? false,
      privateProfile: privacy?['privateProfile'] as bool? ?? false,
      prefs: NotificationPrefs.fromJson(j['notificationPrefs'] as Map<String, dynamic>?),
    );
  }

  @override
  List<Object?> get props => [id, email, emailVerified, displayName, username, avatarUrl, bio, role, plan, hideListeningActivity, privateProfile, prefs];
}

/// Boundary around the external identity provider (Firebase). The backend re-verifies every token it receives.
abstract class IdentityService {
  /// False when the provider isn't configured in this build (e.g. missing Firebase keys).
  bool get available;
  Future<String> signInWithPassword(String email, String password);
  Future<String> signInWithGoogle();
  Future<String?> currentIdToken({bool forceRefresh = true});
  Future<void> signOut();
}

class IdentityException implements Exception {
  const IdentityException(this.code, this.message);
  final String code;
  final String message;
  @override
  String toString() => 'IdentityException($code): $message';
}

abstract class AuthRepository {
  /// Restores a session from the stored refresh token. Returns null when there is none (or it was rejected).
  Future<AppUser?> restore();
  Future<AppUser> login(String email, String password);
  Future<AppUser> loginWithGoogle();
  Future<({AppUser user, bool verificationEmailSent, String? demoInboxUrl})> register({
    required String email,
    required String password,
    required String displayName,
  });
  Future<AppUser?> confirmVerification();
  Future<void> resendVerification(String email);
  Future<void> forgotPassword(String email);
  Future<void> logout();
  Future<AppUser> me();
}
