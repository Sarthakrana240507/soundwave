import 'package:firebase_auth/firebase_auth.dart' as firebase_auth;
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import '../services/api_service.dart';

class AuthProvider extends ChangeNotifier {
  AuthProvider() {
    _auth.authStateChanges().listen((user) async {
      _user = user;
      if (user != null) {
        await syncProfile();
      } else {
        _profile = null;
      }
      _loading = false;
      notifyListeners();
    });
  }

  final firebase_auth.FirebaseAuth _auth = firebase_auth.FirebaseAuth.instance;
  final FirebaseMessaging _messaging = FirebaseMessaging.instance;
  final ApiService _apiService = ApiService();

  firebase_auth.User? _user;
  Map<String, dynamic>? _profile;
  bool _loading = true;

  firebase_auth.User? get user => _user;
  Map<String, dynamic>? get profile => _profile;
  bool get isLoading => _loading;
  bool get isAuthenticated => _user != null;

  Future<void> signIn(String email, String password) async {
    await _auth.signInWithEmailAndPassword(email: email, password: password);
    await syncProfile();
  }

  Future<void> signUp(String name, String email, String password) async {
    final credential = await _auth.createUserWithEmailAndPassword(
      email: email,
      password: password,
    );
    await credential.user?.updateDisplayName(name);
    await _apiService.syncUser(name: name);
    await syncProfile();
  }

  Future<void> resetPassword(String email) {
    return _auth.sendPasswordResetEmail(email: email);
  }

  Future<void> signOut() async {
    await _auth.signOut();
  }

  Future<void> syncProfile() async {
    if (_auth.currentUser == null) return;
    await _apiService.syncUser();
    _profile = await _apiService.getProfile();
    await _registerNotificationToken();
    notifyListeners();
  }

  Future<void> _registerNotificationToken() async {
    try {
      await _messaging.requestPermission();
      final token = await _messaging.getToken();
      if (token != null) {
        await _apiService.registerFcmToken(token);
      }
    } catch (_) {
      // Notification support depends on platform Firebase setup.
    }
  }
}
