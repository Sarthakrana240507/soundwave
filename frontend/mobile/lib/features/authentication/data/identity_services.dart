import 'package:dio/dio.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:google_sign_in/google_sign_in.dart';

import '../../../config/env.dart';
import '../domain/auth.dart';

const _friendly = {
  'invalid-credential': 'Incorrect email or password.',
  'wrong-password': 'Incorrect email or password.',
  'user-not-found': 'Incorrect email or password.',
  'invalid-email': 'Enter a valid email address.',
  'too-many-requests':
      'Too many attempts. Try again later or reset your password.',
  'network-request-failed': 'Network error. Check your connection.',
  'user-disabled': 'This account has been disabled.',
};

/// What went wrong with Google sign-in, in words a person can act on. The generic fallback used to hide, for example, that the device
/// simply had no Google account, or that the app's OAuth client was misconfigured.
String googleSignInMessage(GoogleSignInExceptionCode code) => switch (code) {
  GoogleSignInExceptionCode.canceled => 'Sign-in was cancelled.',
  GoogleSignInExceptionCode.interrupted =>
    'Sign-in was interrupted. Please try again.',
  GoogleSignInExceptionCode.uiUnavailable =>
    'Google sign-in cannot open right now. Try again in a moment.',
  GoogleSignInExceptionCode.userMismatch =>
    'That Google account does not match the one signed in on this device.',
  GoogleSignInExceptionCode.clientConfigurationError ||
  GoogleSignInExceptionCode.providerConfigurationError =>
    'Google sign-in is not set up correctly for this build. Use email and password, or contact support.',
  GoogleSignInExceptionCode.unknownError =>
    'Google sign-in did not complete. Make sure a Google account is added on this device, then try again.',
};

class FirebaseIdentityService implements IdentityService {
  FirebaseIdentityService({required this.configured});
  final bool configured;
  bool _googleReady = false;

  @override
  bool get available => configured;

  FirebaseAuth get _auth => FirebaseAuth.instance;

  @override
  Future<String> signInWithPassword(String email, String password) async {
    try {
      final c = await _auth.signInWithEmailAndPassword(
        email: email,
        password: password,
      );
      return (await c.user!.getIdToken(true))!;
    } on FirebaseAuthException catch (e) {
      throw IdentityException(
        e.code,
        _friendly[e.code] ?? 'Authentication failed. Please try again.',
      );
    }
  }

  @override
  Future<String> signInWithGoogle() async {
    try {
      if (!_googleReady) {
        await GoogleSignIn.instance.initialize(
          serverClientId: Env.googleServerClientId.isEmpty
              ? null
              : Env.googleServerClientId,
        );
        _googleReady = true;
      }
      final account = await GoogleSignIn.instance.authenticate();
      final cred = GoogleAuthProvider.credential(
        idToken: account.authentication.idToken,
      );
      final c = await _auth.signInWithCredential(cred);
      return (await c.user!.getIdToken(true))!;
    } on GoogleSignInException catch (e) {
      throw IdentityException(e.code.name, googleSignInMessage(e.code));
    } on FirebaseAuthException catch (e) {
      throw IdentityException(
        e.code,
        _friendly[e.code] ?? 'Google sign-in failed.',
      );
    }
  }

  @override
  Future<String?> currentIdToken({bool forceRefresh = true}) async {
    final u = _auth.currentUser;
    if (u == null) return null;
    if (forceRefresh) await u.reload();
    return _auth.currentUser?.getIdToken(forceRefresh);
  }

  @override
  Future<void> signOut() async {
    if (!configured) return;
    await _auth.signOut();
    try {
      if (_googleReady) await GoogleSignIn.instance.signOut();
    } catch (_) {
      /* not signed in with Google */
    }
  }
}

/// Used only when no Firebase config is present: every call fails with a clear message instead of pretending to work.
class UnavailableIdentityService implements IdentityService {
  @override
  bool get available => false;
  Never _fail() => throw const IdentityException(
    'unconfigured',
    'Sign-in is not configured for this build (missing Firebase settings).',
  );
  @override
  Future<String> signInWithPassword(String email, String password) async =>
      _fail();
  @override
  Future<String> signInWithGoogle() async => _fail();
  @override
  Future<String?> currentIdToken({bool forceRefresh = true}) async => null;
  @override
  Future<void> signOut() async {}
}

/// Test-harness provider backed by the E2E backend (`/__e2e/*`). Selected only when built with `--dart-define=SW_E2E=true`.
class HarnessIdentityService implements IdentityService {
  HarnessIdentityService(this._baseUrl) : _dio = Dio();
  final String _baseUrl;
  final Dio _dio;
  String? _token;

  @override
  bool get available => true;

  Future<String> _call(String path, Map<String, String> body) async {
    try {
      final r = await _dio.post<dynamic>('$_baseUrl/__e2e/$path', data: body);
      return (r.data as Map)['idToken'] as String;
    } on DioException {
      throw const IdentityException(
        'invalid-credential',
        'Incorrect email or password.',
      );
    }
  }

  @override
  Future<String> signInWithPassword(String email, String password) async =>
      _token = await _call('signin', {'email': email, 'password': password});
  @override
  Future<String> signInWithGoogle() async => _token = await _call('google', {
    'email': 'google.mobile@example.com',
    'name': 'Google Mobile',
  });
  @override
  Future<String?> currentIdToken({bool forceRefresh = true}) async => _token;
  @override
  Future<void> signOut() async => _token = null;
}
