import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:uuid/uuid.dart';

import '../../../core/error/app_exception.dart';
import '../../../core/network/api_client.dart';
import '../../../core/network/token_store.dart';
import '../domain/auth.dart';

class AuthRepositoryImpl implements AuthRepository {
  AuthRepositoryImpl(this._api, this._tokens, this._identity, this._prefs);
  final ApiClient _api;
  final TokenStore _tokens;
  final IdentityService _identity;
  final SharedPreferences _prefs;

  String get _deviceId =>
      _prefs.getString('sw.deviceId') ??
      (() {
        final id = 'mob-${const Uuid().v4()}';
        _prefs.setString('sw.deviceId', id);
        return id;
      })();

  String get _platform => kIsWeb ? 'web' : (defaultTargetPlatform == TargetPlatform.iOS ? 'ios' : 'android');

  Future<AppUser> _exchange(String path, String idToken) async {
    final r = await _api.post<Map<String, dynamic>>(
      path,
      body: {'idToken': idToken, 'client': 'mobile', 'rememberMe': true, 'deviceId': _deviceId, 'platform': _platform, 'deviceName': '$_platform device'},
    );
    final d = r.data;
    await _tokens.save(accessToken: d['accessToken'] as String, refreshToken: d['refreshToken'] as String?);
    return AppUser.fromJson(d['user'] as Map<String, dynamic>);
  }

  Future<T> _identityCall<T>(Future<T> Function() fn) async {
    try {
      return await fn();
    } on IdentityException catch (e) {
      throw AppException(e.code, e.message);
    }
  }

  @override
  Future<AppUser?> restore() async {
    if (await _tokens.readRefreshToken() == null) return null;
    final token = await _api.refreshAccessToken();
    if (token == null) return null;
    return me();
  }

  @override
  Future<AppUser> me() async => AppUser.fromJson((await _api.get<Map<String, dynamic>>('/users/me')).data);

  @override
  Future<AppUser> login(String email, String password) async =>
      _exchange('/auth/login', await _identityCall(() => _identity.signInWithPassword(email, password)));

  @override
  Future<AppUser> loginWithGoogle() async => _exchange('/auth/google', await _identityCall(_identity.signInWithGoogle));

  @override
  Future<({AppUser user, bool verificationEmailSent, String? demoInboxUrl})> register({
    required String email,
    required String password,
    required String displayName,
  }) async {
    final d = (await _api.post<Map<String, dynamic>>('/auth/register', body: {'email': email, 'password': password, 'displayName': displayName})).data;
    return (
      user: AppUser.fromJson(d['user'] as Map<String, dynamic>),
      verificationEmailSent: d['verificationEmailSent'] as bool? ?? false,
      demoInboxUrl: d['demoInboxUrl'] as String?,
    );
  }

  @override
  Future<AppUser?> confirmVerification() async {
    final token = await _identity.currentIdToken(forceRefresh: true);
    if (token == null) return null;
    return AppUser.fromJson((await _api.post<Map<String, dynamic>>('/auth/verify-email', body: {'idToken': token})).data);
  }

  @override
  Future<void> resendVerification(String email) async {
    await _api.post<Map<String, dynamic>>('/auth/resend-verification', body: {'email': email});
  }

  @override
  Future<void> forgotPassword(String email) async {
    await _api.post<Map<String, dynamic>>('/auth/forgot-password', body: {'email': email});
  }

  @override
  Future<void> logout() async {
    final refresh = await _tokens.readRefreshToken();
    try {
      if (refresh != null) await _api.post<Map<String, dynamic>>('/auth/logout', body: {'refreshToken': refresh});
    } catch (_) {
      /* the session is cleared locally either way */
    }
    await _tokens.clear();
    await _identity.signOut();
  }
}
