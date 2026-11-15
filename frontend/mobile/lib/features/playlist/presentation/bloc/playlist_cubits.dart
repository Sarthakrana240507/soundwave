import 'dart:async';

import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../../core/error/app_exception.dart';
import '../../../music/domain/entities.dart';
import '../../domain/playlist.dart';

// ---------- list of the user's playlists ----------

class PlaylistsState extends Equatable {
  const PlaylistsState({
    this.items = const [],
    this.nextCursor,
    this.loading = true,
    this.error,
  });
  final List<PlaylistBrief> items;
  final String? nextCursor;
  final bool loading;
  final AppException? error;
  @override
  List<Object?> get props => [items, nextCursor, loading, error];
}

class PlaylistsCubit extends Cubit<PlaylistsState> {
  PlaylistsCubit(this._repo) : super(const PlaylistsState());
  final PlaylistRepository _repo;
  PlaylistRepository get repo => _repo;
  bool _paging = false;

  Future<void> load() async {
    emit(PlaylistsState(items: state.items, loading: state.items.isEmpty));
    try {
      final p = await _repo.list();
      emit(
        PlaylistsState(
          items: p.items,
          nextCursor: p.nextCursor,
          loading: false,
        ),
      );
    } catch (e) {
      emit(
        PlaylistsState(
          items: state.items,
          loading: false,
          error: AppException.from(e),
        ),
      );
    }
  }

  Future<void> loadMore() async {
    if (state.nextCursor == null || _paging) return;
    _paging = true;
    try {
      final p = await _repo.list(cursor: state.nextCursor);
      emit(
        PlaylistsState(
          items: [...state.items, ...p.items],
          nextCursor: p.nextCursor,
          loading: false,
        ),
      );
    } catch (_) {
      /* next scroll retries */
    } finally {
      _paging = false;
    }
  }

  /// Server-confirmed create; the new playlist appears first. Throws [AppException] for the form to show.
  Future<PlaylistBrief> create(
    String name, {
    String? description,
    bool public = false,
  }) async {
    try {
      final p = await _repo.create(
        name,
        description: description,
        public: public,
      );
      emit(
        PlaylistsState(
          items: [p, ...state.items],
          nextCursor: state.nextCursor,
          loading: false,
        ),
      );
      return p;
    } catch (e) {
      throw AppException.from(e);
    }
  }

  Future<void> delete(String id) async {
    try {
      await _repo.delete(id);
    } catch (e) {
      throw AppException.from(e);
    }
    emit(
      PlaylistsState(
        items: state.items.where((p) => p.id != id).toList(),
        nextCursor: state.nextCursor,
        loading: false,
      ),
    );
  }

  /// Keep the list in step after a detail-page edit without refetching.
  void upsert(PlaylistBrief b) => emit(
    PlaylistsState(
      items: [for (final p in state.items) p.id == b.id ? b : p],
      nextCursor: state.nextCursor,
      loading: false,
    ),
  );
}

// ---------- one playlist ----------

class PlaylistDetailState extends Equatable {
  const PlaylistDetailState({
    this.detail,
    this.loading = true,
    this.error,
    this.notice,
    this.noticeIsError = false,
    this.noticeId = 0,
    this.saving = 0,
  });
  final PlaylistDetail? detail;
  final bool loading;
  final AppException? error;
  final String? notice;
  final bool noticeIsError;
  final int noticeId;

  /// Writes in flight; the UI shows a subtle indicator rather than blocking input.
  final int saving;

  PlaylistDetailState copyWith({
    PlaylistDetail? detail,
    bool? loading,
    AppException? error,
    bool clearError = false,
    int? saving,
  }) => PlaylistDetailState(
    detail: detail ?? this.detail,
    loading: loading ?? this.loading,
    error: clearError ? null : (error ?? this.error),
    notice: notice,
    noticeIsError: noticeIsError,
    noticeId: noticeId,
    saving: saving ?? this.saving,
  );

  PlaylistDetailState withNotice(String text, {bool error = false}) =>
      PlaylistDetailState(
        detail: detail,
        loading: loading,
        error: this.error,
        notice: text,
        noticeIsError: error,
        noticeId: noticeId + 1,
        saving: saving,
      );

  @override
  List<Object?> get props => [detail, loading, error, noticeId, saving];
}

/// Optimistic edits that stay correct under concurrency:
///  * writes are serialized, so each one carries the version returned by the previous one;
///  * a 409 VERSION_CONFLICT means someone else edited — we discard the optimistic change and reload the truth;
///  * any other failure rolls back to the pre-edit snapshot.
class PlaylistDetailCubit extends Cubit<PlaylistDetailState> {
  PlaylistDetailCubit(this._repo, this.id) : super(const PlaylistDetailState());
  final PlaylistRepository _repo;
  final String id;
  PlaylistRepository get repo => _repo;
  Future<void> _tail = Future.value();

  Future<void> load({bool quiet = false}) async {
    if (!quiet) {
      emit(
        PlaylistDetailState(
          detail: state.detail,
          loading: state.detail == null,
        ),
      );
    }
    try {
      final d = await _repo.get(id);
      // A background reload must never overwrite an optimistic edit that is still in flight, nor go back in time.
      if (quiet && (state.saving > 0 || (state.detail != null && d.brief.version < state.detail!.brief.version))) return;
      emit(state.copyWith(detail: d, loading: false, clearError: true));
    } catch (e) {
      emit(state.copyWith(loading: false, error: AppException.from(e)));
    }
  }

  /// Run [write] after any earlier edit finishes. [optimistic] mutates the local copy immediately.
  Future<void> _edit(
    PlaylistDetail Function(PlaylistDetail) optimistic,
    Future<PlaylistWrite> Function(int version) write, {
    String? okNotice,
  }) {
    final before = state.detail;
    if (before == null) return Future.value();
    emit(state.copyWith(detail: optimistic(before), saving: state.saving + 1));
    final run = _tail.then((_) async {
      final base = state
          .detail!
          .brief
          .version; // version after the previous write settled
      try {
        final w = await write(base);
        final cur = state.detail!;
        emit(
          state.copyWith(
            detail: cur.copyWith(brief: _bump(cur.brief, w)),
            saving: state.saving - 1,
          ),
        );
        if (okNotice != null) emit(state.withNotice(okNotice));
      } catch (e) {
        final err = AppException.from(e);
        if (err.code == 'VERSION_CONFLICT') {
          emit(state.copyWith(saving: state.saving - 1));
          await load(quiet: true);
          emit(
            state.withNotice(
              'This playlist was changed by someone else. We reloaded the latest version.',
              error: true,
            ),
          );
        } else {
          emit(state.copyWith(detail: before, saving: state.saving - 1));
          emit(state.withNotice(err.message, error: true));
          if (state.saving == 0) {
            unawaited(load(quiet: true)); // re-sync; harmless if we're offline
          }
        }
      }
    });
    _tail = run.catchError((_) {});
    return run;
  }

  PlaylistBrief _bump(PlaylistBrief b, PlaylistWrite w) => PlaylistBrief(
    id: b.id,
    name: b.name,
    description: b.description,
    coverUrl: b.coverUrl,
    ownerName: b.ownerName,
    visibility: b.visibility,
    collaborative: b.collaborative,
    trackCount: w.trackCount,
    version: w.version,
    role: b.role,
  );

  Future<void> removeSong(String songId) => _edit(
    (d) => d.copyWith(tracks: d.tracks.where((s) => s.id != songId).toList()),
    (v) => _repo.removeSong(id, songId, expectedVersion: v),
  );

  Future<void> reorder(int oldIndex, int newIndex) {
    final d = state.detail;
    if (d == null) return Future.value();
    final target = newIndex > oldIndex
        ? newIndex - 1
        : newIndex; // ReorderableListView reports the post-removal slot
    if (target == oldIndex) return Future.value(); // dropped back where it was: no write
    List<Song> moved(List<Song> t) {
      final c = [...t];
      c.insert(target, c.removeAt(oldIndex));
      return c;
    }

    // `d.tracks` already includes earlier queued edits (they are applied optimistically), and writes run in order,
    // so this is exactly the permutation the server will hold when this write runs.
    final next = moved(d.tracks).map((s) => s.id).toList();
    return _edit(
      (d) => d.copyWith(tracks: moved(d.tracks)),
      (v) => _repo.reorder(id, next, expectedVersion: v),
    );
  }

  Future<void> rename({String? name, String? description, bool? public}) async {
    final d = state.detail;
    if (d == null) return;
    await _edit(
      (d) => d.copyWith(
        brief: PlaylistBrief(
          id: d.brief.id,
          name: name ?? d.brief.name,
          description: description ?? d.brief.description,
          coverUrl: d.brief.coverUrl,
          ownerName: d.brief.ownerName,
          visibility: public == null
              ? d.brief.visibility
              : (public ? 'public' : 'private'),
          collaborative: d.brief.collaborative,
          trackCount: d.brief.trackCount,
          version: d.brief.version,
          role: d.brief.role,
        ),
      ),
      (v) => _repo.rename(
        id,
        name: name,
        description: description,
        public: public,
        expectedVersion: v,
      ),
      okNotice: 'Saved',
    );
  }

  Future<void> toggleFollow() async {
    final d = state.detail;
    if (d == null) return;
    final want = !d.isFollowing;
    emit(state.copyWith(detail: d.copyWith(isFollowing: want)));
    try {
      await _repo.setFollowed(id, want);
    } catch (e) {
      emit(state.copyWith(detail: d));
      emit(state.withNotice(AppException.from(e).message, error: true));
    }
  }

  Future<List<HistoryEntry>> history() => _repo.history(id);
}
