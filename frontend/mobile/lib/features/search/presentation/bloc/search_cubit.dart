import 'dart:async';

import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../../core/error/app_exception.dart';
import '../../../music/domain/entities.dart';
import '../../../music/domain/repositories.dart';

enum SearchPhase { idle, loading, results, empty, failure }

class SearchState extends Equatable {
  const SearchState({this.query = '', this.phase = SearchPhase.idle, this.results = const SearchResults(), this.suggestions = const [], this.recent = const [], this.trending = const [], this.error});
  final String query;
  final SearchPhase phase;
  final SearchResults results;
  final List<Suggestion> suggestions;
  final List<String> recent;
  final List<String> trending;
  final AppException? error;

  SearchState copyWith({String? query, SearchPhase? phase, SearchResults? results, List<Suggestion>? suggestions, List<String>? recent, List<String>? trending, AppException? error}) =>
      SearchState(query: query ?? this.query, phase: phase ?? this.phase, results: results ?? this.results, suggestions: suggestions ?? this.suggestions, recent: recent ?? this.recent, trending: trending ?? this.trending, error: error);

  @override
  List<Object?> get props => [query, phase, results, suggestions, recent, trending, error];
}

/// Debounced search. Out-of-order responses are discarded so a slow request for "ab" can't overwrite results for "abc".
class SearchCubit extends Cubit<SearchState> {
  SearchCubit(this._repo, {this.debounce = const Duration(milliseconds: 300)}) : super(const SearchState());
  final SearchRepository _repo;
  final Duration debounce;
  Timer? _timer;
  int _seq = 0;

  Future<void> loadLanding() async {
    try {
      final r = await Future.wait([_repo.recentSearches(), _repo.trending()]);
      emit(state.copyWith(recent: r[0], trending: r[1]));
    } catch (_) {/* the landing lists are optional */}
  }

  void queryChanged(String raw) {
    final q = raw.trim();
    _timer?.cancel();
    final seq = ++_seq;
    if (q.isEmpty) return emit(SearchState(recent: state.recent, trending: state.trending));
    emit(state.copyWith(query: q, phase: SearchPhase.loading));
    _timer = Timer(debounce, () => _run(q, seq, save: false));
  }

  /// Submitting (keyboard "search") saves the query to the user's history.
  void submit(String raw) {
    final q = raw.trim();
    if (q.isEmpty) return;
    _timer?.cancel();
    final seq = ++_seq;
    emit(state.copyWith(query: q, phase: SearchPhase.loading));
    unawaited(_run(q, seq, save: true));
  }

  Future<void> _run(String q, int seq, {required bool save}) async {
    try {
      final results = await _repo.searchAll(q, save: save);
      if (seq != _seq) return;
      emit(state.copyWith(query: q, phase: results.isEmpty ? SearchPhase.empty : SearchPhase.results, results: results));
    } catch (e) {
      if (seq != _seq) return;
      emit(state.copyWith(phase: SearchPhase.failure, error: AppException.from(e)));
    }
  }

  Future<void> clearRecent() async {
    try {
      await _repo.clearRecentSearches();
      emit(state.copyWith(recent: const []));
    } catch (_) {}
  }

  @override
  Future<void> close() {
    _timer?.cancel();
    return super.close();
  }
}
