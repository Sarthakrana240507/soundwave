import '../../../core/network/api_client.dart';
import '../../authentication/domain/auth.dart';
import '../domain/account.dart';

class AccountRepositoryImpl implements AccountRepository {
  AccountRepositoryImpl(this._api);
  final ApiClient _api;

  Future<AppUser> _patch(Map<String, dynamic> body) async => AppUser.fromJson((await _api.patch<Map<String, dynamic>>('/users/me', body: body)).data);

  @override
  Future<AppUser> updateProfile({String? displayName, String? username, String? bio, bool? hideListeningActivity, bool? privateProfile}) => _patch({
        'displayName': ?displayName,
        'username': ?username,
        'bio': ?bio,
        if (hideListeningActivity != null || privateProfile != null)
          'privacy': {'hideListeningActivity': ?hideListeningActivity, 'privateProfile': ?privateProfile},
      });

  @override
  Future<AppUser> setNotificationPrefs(NotificationPrefs prefs) => _patch({'notificationPrefs': prefs.toJson()});

  @override
  Future<void> deleteAccount() async {
    await _api.delete<dynamic>('/users/me');
  }
}
