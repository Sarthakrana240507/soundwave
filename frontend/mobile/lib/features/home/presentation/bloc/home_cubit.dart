import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../../core/error/app_exception.dart';
import '../../../music/domain/entities.dart';
import '../../../music/domain/repositories.dart';

enum LoadStatus { loading, success, failure }

/// One home section's lifecycle. Sections load and fail independently so one bad endpoint never blanks the screen.
class Section<T> extends Equatable {
  const Section.loading() : this._(LoadStatus.loading, null, null);
  const Section.ok(T data) : this._(LoadStatus.success, data, null);
  const Section.failed(Object error) : this._(LoadStatus.failure, null, error);
  const Section._(this.status, this.data, this.error);
  final LoadStatus status;
  final T? data;
  final Object? error;
  @override
  List<Object?> get props => [status, data, error];
}

class HomeState extends Equatable {
  const HomeState({
    this.recent = const Section.loading(), this.mixes = const Section.loading(), this.recommended = const Section.loading(), this.trending = const Section.loading(),
    this.newSongs = const Section.loading(), this.albums = const Section.loading(), this.artists = const Section.loading(), this.genres = const Section.loading(),
  });
  final Section<List<RecentPlay>> recent;
  final Section<List<DailyMix>> mixes;
  final Section<List<Recommendation>> recommended;
  final Section<List<Song>> trending;
  final Section<List<Song>> newSongs;
  final Section<List<Album>> albums;
  final Section<List<Artist>> artists;
  final Section<List<Genre>> genres;

  HomeState copyWith({Section<List<RecentPlay>>? recent, Section<List<DailyMix>>? mixes, Section<List<Recommendation>>? recommended, Section<List<Song>>? trending, Section<List<Song>>? newSongs, Section<List<Album>>? albums, Section<List<Artist>>? artists, Section<List<Genre>>? genres}) => HomeState(
        recent: recent ?? this.recent, mixes: mixes ?? this.mixes, recommended: recommended ?? this.recommended, trending: trending ?? this.trending,
        newSongs: newSongs ?? this.newSongs, albums: albums ?? this.albums, artists: artists ?? this.artists, genres: genres ?? this.genres,
      );

  @override
  List<Object?> get props => [recent, mixes, recommended, trending, newSongs, albums, artists, genres];
}

class HomeCubit extends Cubit<HomeState> {
  HomeCubit(this._discovery, this._catalog) : super(const HomeState());
  final DiscoveryRepository _discovery;
  final CatalogRepository _catalog;

  Future<Section<T>> _run<T>(Future<T> Function() f) async {
    try {
      return Section.ok(await f());
    } catch (e) {
      return Section.failed(AppException.from(e));
    }
  }

  Future<void> load() async {
    emit(const HomeState());
    await Future.wait([
      _run(_discovery.recentlyPlayed).then((s) => emit(state.copyWith(recent: s))),
      _run(_discovery.dailyMixes).then((s) => emit(state.copyWith(mixes: s))),
      _run(() => _discovery.recommendations(limit: 12)).then((s) => emit(state.copyWith(recommended: s))),
      _run(() async => (await _catalog.songs(sort: SongSort.popular, limit: 10)).items).then((s) => emit(state.copyWith(trending: s))),
      _run(() async => (await _catalog.songs(limit: 10)).items).then((s) => emit(state.copyWith(newSongs: s))),
      _run(() async => (await _catalog.albums(limit: 12)).items).then((s) => emit(state.copyWith(albums: s))),
      _run(() async => (await _catalog.artists(limit: 12)).items).then((s) => emit(state.copyWith(artists: s))),
      _run(_catalog.genres).then((s) => emit(state.copyWith(genres: s))),
    ]);
  }
}
