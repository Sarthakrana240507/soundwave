import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Access token: memory only. Refresh token: the platform keystore/keychain (never SharedPreferences).
abstract class TokenStore {
  String? get accessToken;
  Future<void> save({required String accessToken, String? refreshToken});
  Future<String?> readRefreshToken();
  Future<void> clear();
}

class SecureTokenStore implements TokenStore {
  SecureTokenStore([FlutterSecureStorage? storage]) : _storage = storage ?? const FlutterSecureStorage();

  static const _refreshKey = 'sw.refresh_token';
  final FlutterSecureStorage _storage;
  String? _access;

  @override
  String? get accessToken => _access;

  @override
  Future<void> save({required String accessToken, String? refreshToken}) async {
    _access = accessToken;
    if (refreshToken != null) await _storage.write(key: _refreshKey, value: refreshToken);
  }

  @override
  Future<String?> readRefreshToken() => _storage.read(key: _refreshKey);

  @override
  Future<void> clear() async {
    _access = null;
    await _storage.delete(key: _refreshKey);
  }
}
