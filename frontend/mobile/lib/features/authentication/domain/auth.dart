import 'package:equatable/equatable.dart';

class AppUser extends Equatable {
  const AppUser({required this.id, required this.email, required this.emailVerified, required this.displayName, required this.role, required this.plan, this.username, this.avatarUrl});
  final String id;
  final String email;
  final bool emailVerified;
  final String displayName;
  final String? username;
  final String? avatarUrl;
  final String role;
  final String plan;

  bool get isPremium => plan != 'free';

  factory AppUser.fromJson(Map<String, dynamic> j) => AppUser(
        id: j['id'] as String,
        email: j['email'] as String,
        emailVerified: j['emailVerified'] as bool? ?? false,
        displayName: j['displayName'] as String,
        username: j['username'] as String?,
        avatarUrl: j['avatarUrl'] as String?,
        role: j['role'] as String? ?? 'user',
        plan: j['plan'] as String? ?? 'free',
      );

  @override
  List<Object?> get props => [id, email, emailVerified, displayName, username, avatarUrl, role, plan];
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
  Future<({AppUser user, bool verificationEmailSent})> register({required String email, required String password, required String displayName});
  Future<AppUser?> confirmVerification();
  Future<void> resendVerification(String email);
  Future<void> forgotPassword(String email);
  Future<void> logout();
  Future<AppUser> me();
}
