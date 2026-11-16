import '../../authentication/domain/auth.dart';

abstract class AccountRepository {
  /// Only the fields passed are changed. Throws AppException (e.g. USERNAME_TAKEN).
  Future<AppUser> updateProfile({String? displayName, String? username, String? bio, bool? hideListeningActivity, bool? privateProfile});
  Future<AppUser> setNotificationPrefs(NotificationPrefs prefs);
  /// Permanently deletes the account (server anonymises it and revokes every session).
  Future<void> deleteAccount();
}

/// Mirrors the server's rules so most mistakes are caught before a request is made (the server still validates).
String? validateUsername(String v) {
  if (v.isEmpty) return null; // optional
  return RegExp(r'^[a-z0-9_]{3,30}$').hasMatch(v) ? null : 'Use 3–30 lowercase letters, digits or underscores.';
}

String? validateDisplayName(String v) {
  final t = v.trim();
  if (t.isEmpty) return 'Enter a name.';
  return t.length > 60 ? 'Names can be up to 60 characters.' : null;
}

String? validateBio(String v) => v.length > 300 ? 'Bios can be up to 300 characters.' : null;
