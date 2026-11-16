import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../../core/error/app_exception.dart';
import '../../../authentication/domain/auth.dart';
import '../../domain/account.dart';

class SettingsState extends Equatable {
  const SettingsState({required this.user, this.busy = false, this.notice, this.noticeIsError = false, this.noticeId = 0});
  final AppUser user;
  final bool busy;
  final String? notice;
  final bool noticeIsError;
  final int noticeId;

  SettingsState copyWith({AppUser? user, bool? busy}) => SettingsState(user: user ?? this.user, busy: busy ?? this.busy, notice: notice, noticeIsError: noticeIsError, noticeId: noticeId);
  SettingsState withNotice(String text, {bool error = false}) => SettingsState(user: user, busy: busy, notice: text, noticeIsError: error, noticeId: noticeId + 1);

  @override
  List<Object?> get props => [user, busy, noticeId];
}

/// Edits to the signed-in account. Toggles apply instantly and roll back if the server refuses;
/// every confirmed change is pushed to [onUserChanged] so the rest of the app (AuthBloc) sees the new profile.
class SettingsCubit extends Cubit<SettingsState> {
  SettingsCubit(this._repo, AppUser user, {required this.onUserChanged}) : super(SettingsState(user: user));
  final AccountRepository _repo;
  final void Function(AppUser) onUserChanged;

  void _confirmed(AppUser u) {
    emit(state.copyWith(user: u));
    onUserChanged(u);
  }

  /// Returns null on success, or the message to show next to the form (e.g. "That username is already taken").
  Future<String?> saveProfile({required String displayName, required String username, required String bio}) async {
    final err = validateDisplayName(displayName) ?? validateUsername(username) ?? validateBio(bio);
    if (err != null) return err;
    emit(state.copyWith(busy: true));
    try {
      final u = state.user;
      _confirmed(await _repo.updateProfile(
        displayName: displayName.trim() == u.displayName ? null : displayName.trim(),
        username: username.isEmpty || username == u.username ? null : username,
        bio: bio == (u.bio ?? '') ? null : bio,
      ));
      emit(state.copyWith(busy: false).withNotice('Profile saved'));
      return null;
    } catch (e) {
      emit(state.copyWith(busy: false));
      return AppException.from(e).message;
    }
  }

  Future<void> setPrivacy({bool? hideListeningActivity, bool? privateProfile}) async {
    final before = state.user;
    emit(state.copyWith(user: AppUser(
      id: before.id, email: before.email, emailVerified: before.emailVerified, displayName: before.displayName, role: before.role, plan: before.plan,
      username: before.username, avatarUrl: before.avatarUrl, bio: before.bio, prefs: before.prefs,
      hideListeningActivity: hideListeningActivity ?? before.hideListeningActivity, privateProfile: privateProfile ?? before.privateProfile,
    )));
    try {
      _confirmed(await _repo.updateProfile(hideListeningActivity: hideListeningActivity, privateProfile: privateProfile));
    } catch (e) {
      emit(state.copyWith(user: before).withNotice(AppException.from(e).message, error: true));
    }
  }

  Future<void> setPrefs(NotificationPrefs prefs) async {
    final before = state.user;
    emit(state.copyWith(user: AppUser(
      id: before.id, email: before.email, emailVerified: before.emailVerified, displayName: before.displayName, role: before.role, plan: before.plan,
      username: before.username, avatarUrl: before.avatarUrl, bio: before.bio, hideListeningActivity: before.hideListeningActivity, privateProfile: before.privateProfile, prefs: prefs,
    )));
    try {
      _confirmed(await _repo.setNotificationPrefs(prefs));
    } catch (e) {
      emit(state.copyWith(user: before).withNotice(AppException.from(e).message, error: true));
    }
  }

  /// True when the account was deleted (the caller then signs out locally).
  Future<bool> deleteAccount() async {
    emit(state.copyWith(busy: true));
    try {
      await _repo.deleteAccount();
      return true;
    } catch (e) {
      emit(state.copyWith(busy: false).withNotice(AppException.from(e).message, error: true));
      return false;
    }
  }
}
