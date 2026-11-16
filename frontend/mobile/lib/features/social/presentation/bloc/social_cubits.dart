import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../../core/error/app_exception.dart';
import '../../../playlist/domain/playlist.dart';
import '../../domain/social.dart';

// ---------------------------------------------------------------- friends' activity feed

class FeedState extends Equatable {
  const FeedState({this.items = const [], this.nextCursor, this.loading = true, this.error});
  final List<ActivityItem> items;
  final String? nextCursor;
  final bool loading;
  final AppException? error;
  @override
  List<Object?> get props => [items, nextCursor, loading, error];
}

class FeedCubit extends Cubit<FeedState> {
  FeedCubit(this._repo) : super(const FeedState());
  final SocialRepository _repo;
  bool _paging = false;

  Future<void> load() async {
    emit(FeedState(items: state.items, loading: state.items.isEmpty));
    try {
      final p = await _repo.feed();
      emit(FeedState(items: p.items, nextCursor: p.nextCursor, loading: false));
    } catch (e) {
      emit(FeedState(items: state.items, loading: false, error: AppException.from(e)));
    }
  }

  Future<void> loadMore() async {
    if (state.nextCursor == null || _paging) return;
    _paging = true;
    try {
      final p = await _repo.feed(cursor: state.nextCursor);
      emit(FeedState(items: [...state.items, ...p.items], nextCursor: p.nextCursor, loading: false));
    } catch (_) {/* next scroll retries */} finally {
      _paging = false;
    }
  }
}

// ---------------------------------------------------------------- someone's profile

class ProfileState extends Equatable {
  const ProfileState({this.profile, this.playlists = const [], this.activity = const [], this.loading = true, this.error, this.notice, this.noticeId = 0});
  final Profile? profile;
  final List<PlaylistBrief> playlists;
  final List<ActivityItem> activity;
  final bool loading;
  final AppException? error;
  final String? notice;
  final int noticeId;

  ProfileState copyWith({Profile? profile, List<PlaylistBrief>? playlists, List<ActivityItem>? activity, bool? loading, AppException? error, bool clearError = false}) => ProfileState(
        profile: profile ?? this.profile, playlists: playlists ?? this.playlists, activity: activity ?? this.activity, loading: loading ?? this.loading,
        error: clearError ? null : (error ?? this.error), notice: notice, noticeId: noticeId,
      );

  ProfileState withNotice(String text) => ProfileState(profile: profile, playlists: playlists, activity: activity, loading: loading, error: error, notice: text, noticeId: noticeId + 1);

  @override
  List<Object?> get props => [profile, playlists, activity, loading, error, noticeId];
}

class ProfileCubit extends Cubit<ProfileState> {
  ProfileCubit(this._repo, this.userId) : super(const ProfileState());
  final SocialRepository _repo;
  final String userId;
  bool _toggling = false;

  Future<void> load() async {
    emit(state.copyWith(loading: state.profile == null, clearError: true));
    try {
      final p = await _repo.profile(userId);
      // A locked (private) profile exposes nothing beyond name and avatar, so don't even ask for the rest.
      final rest = p.locked ? (const <PlaylistBrief>[], const <ActivityItem>[]) : await (_repo.publicPlaylists(userId), _repo.activity(userId, limit: 10)).wait.then((r) => (r.$1, r.$2.items));
      emit(state.copyWith(profile: p, playlists: rest.$1, activity: rest.$2, loading: false));
    } catch (e) {
      emit(state.copyWith(loading: false, error: AppException.from(e)));
    }
  }

  /// Optimistic follow/unfollow with the follower count kept in step; ignored while one is in flight.
  Future<void> toggleFollow() async {
    final p = state.profile;
    if (p == null || p.isSelf || _toggling) return;
    _toggling = true;
    final want = !p.isFollowing;
    emit(state.copyWith(profile: p.copyWith(isFollowing: want, followerCount: (p.followerCount + (want ? 1 : -1)).clamp(0, 1 << 30))));
    try {
      await _repo.setFollowed(userId, want);
      if (p.locked && want) await load(); // following a private profile unlocks it
    } catch (e) {
      emit(state.copyWith(profile: p));
      emit(state.withNotice(AppException.from(e).message));
    } finally {
      _toggling = false;
    }
  }
}
