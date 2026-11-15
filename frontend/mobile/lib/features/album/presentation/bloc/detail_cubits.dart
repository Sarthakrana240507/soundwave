import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../../core/error/app_exception.dart';
import '../../../home/presentation/bloc/home_cubit.dart';
import '../../../music/domain/entities.dart';
import '../../../music/domain/repositories.dart';

class AlbumCubit extends Cubit<Section<Album>> {
  AlbumCubit(this._repo, this.id) : super(const Section.loading());
  final CatalogRepository _repo;
  final String id;

  Future<void> load() async {
    emit(const Section.loading());
    try {
      emit(Section.ok(await _repo.album(id)));
    } catch (e) {
      emit(Section.failed(AppException.from(e)));
    }
  }
}

class ArtistCubit extends Cubit<Section<Artist>> {
  ArtistCubit(this._repo, this.id) : super(const Section.loading());
  final CatalogRepository _repo;
  final String id;
  bool busy = false;
  String? lastError;

  Future<void> load() async {
    emit(const Section.loading());
    try {
      emit(Section.ok(await _repo.artist(id)));
    } catch (e) {
      emit(Section.failed(AppException.from(e)));
    }
  }

  /// Optimistic follow/unfollow with rollback.
  Future<void> toggleFollow() async {
    final a = state.data;
    if (a == null || busy) return;
    busy = true;
    final want = !a.isFollowing;
    emit(Section.ok(a.copyWith(isFollowing: want, followerCount: a.followerCount + (want ? 1 : -1))));
    try {
      await _repo.setArtistFollowed(id, want);
      lastError = null;
    } catch (e) {
      lastError = AppException.from(e).message;
      emit(Section.ok(a));
    } finally {
      busy = false;
    }
  }
}

class GenreSongsCubit extends Cubit<Section<List<Song>>> {
  GenreSongsCubit(this._repo, this.genreId) : super(const Section.loading());
  final CatalogRepository _repo;
  final String genreId;
  String? _cursor;
  bool loadingMore = false;
  bool get hasMore => _cursor != null;

  Future<void> load() async {
    emit(const Section.loading());
    try {
      final p = await _repo.songs(sort: SongSort.popular, genreId: genreId);
      _cursor = p.nextCursor;
      emit(Section.ok(p.items));
    } catch (e) {
      emit(Section.failed(AppException.from(e)));
    }
  }

  Future<void> more() async {
    if (_cursor == null || loadingMore || state.data == null) return;
    loadingMore = true;
    try {
      final p = await _repo.songs(sort: SongSort.popular, genreId: genreId, cursor: _cursor);
      _cursor = p.nextCursor;
      emit(Section.ok([...state.data!, ...p.items]));
    } catch (_) {/* keep what we have; the user can scroll again to retry */} finally {
      loadingMore = false;
    }
  }
}
