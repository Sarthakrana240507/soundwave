import 'package:flutter_bloc/flutter_bloc.dart';

import '../../domain/repositories.dart';

/// All liked song ids, so a heart is correct for any song anywhere in the app. Toggles are optimistic and roll back on failure.
class LikedCubit extends Cubit<Set<String>> {
  LikedCubit(this._repo) : super(const {});
  final LibraryRepository _repo;
  final _pending = <String>{};

  /// Last error message for the UI to surface (null when the last action succeeded).
  String? lastError;

  Future<void> load() async {
    try {
      emit(await _repo.likedSongIds());
    } catch (_) {/* hearts just start empty; the next load retries */}
  }

  bool isLiked(String id) => state.contains(id);

  Future<void> toggle(String id) async {
    if (!_pending.add(id)) return; // ignore double-taps while a request is in flight
    final wasLiked = state.contains(id);
    emit(wasLiked ? ({...state}..remove(id)) : {...state, id});
    try {
      await _repo.setLiked(id, !wasLiked);
      lastError = null;
    } catch (e) {
      lastError = "Couldn't update your liked songs.";
      emit(wasLiked ? {...state, id} : ({...state}..remove(id)));
    } finally {
      _pending.remove(id);
    }
  }

  void clear() => emit(const {});
}
