import 'dart:async';

import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../../core/error/app_exception.dart';
import '../../domain/notifications.dart';

class NotificationsState extends Equatable {
  const NotificationsState({this.items = const [], this.unread = 0, this.nextCursor, this.loading = false, this.error, this.loaded = false});
  final List<NotificationItem> items;
  final int unread;
  final String? nextCursor;
  final bool loading;
  final bool loaded;
  final AppException? error;

  NotificationsState copyWith({List<NotificationItem>? items, int? unread, String? nextCursor, bool clearCursor = false, bool? loading, bool? loaded, AppException? error, bool clearError = false}) => NotificationsState(
        items: items ?? this.items, unread: unread ?? this.unread, nextCursor: clearCursor ? null : (nextCursor ?? this.nextCursor), loading: loading ?? this.loading,
        loaded: loaded ?? this.loaded, error: clearError ? null : (error ?? this.error),
      );

  @override
  List<Object?> get props => [items, unread, nextCursor, loading, loaded, error];
}

/// App-wide inbox + unread badge. The badge is refreshed on a timer and whenever a push arrives; the list loads on demand.
class NotificationsCubit extends Cubit<NotificationsState> {
  NotificationsCubit(this._repo) : super(const NotificationsState());
  final NotificationRepository _repo;
  Timer? _poll;
  bool _paging = false;

  /// Start refreshing the badge every [every] while signed in. Failures are silent: a badge isn't worth an error.
  void startPolling({Duration every = const Duration(seconds: 60)}) {
    _poll?.cancel();
    unawaited(refreshUnread());
    _poll = Timer.periodic(every, (_) => unawaited(refreshUnread()));
  }

  void stopPolling() {
    _poll?.cancel();
    _poll = null;
  }

  Future<void> refreshUnread() async {
    try {
      final n = await _repo.unreadCount();
      if (!isClosed && n != state.unread) emit(state.copyWith(unread: n));
    } catch (_) {/* try again next tick */}
  }

  Future<void> load() async {
    emit(state.copyWith(loading: state.items.isEmpty, clearError: true));
    try {
      final page = await _repo.list();
      final n = await _repo.unreadCount().catchError((_) => state.unread);
      emit(state.copyWith(items: page.items, nextCursor: page.nextCursor, clearCursor: page.nextCursor == null, unread: n, loading: false, loaded: true));
    } catch (e) {
      emit(state.copyWith(loading: false, error: AppException.from(e)));
    }
  }

  Future<void> loadMore() async {
    if (state.nextCursor == null || _paging) return;
    _paging = true;
    try {
      final page = await _repo.list(cursor: state.nextCursor);
      emit(state.copyWith(items: [...state.items, ...page.items], nextCursor: page.nextCursor, clearCursor: page.nextCursor == null));
    } catch (_) {/* next scroll retries */} finally {
      _paging = false;
    }
  }

  /// Optimistic; restored if the server refuses. Safe to call for an already-read item.
  Future<void> markRead(String id) async {
    final before = state;
    final i = state.items.indexWhere((n) => n.id == id);
    if (i < 0 || state.items[i].read) return;
    final items = [...state.items]..[i] = state.items[i].asRead();
    emit(state.copyWith(items: items, unread: (state.unread - 1).clamp(0, 1 << 30)));
    try {
      await _repo.markRead(id);
    } catch (_) {
      if (!isClosed) emit(before);
    }
  }

  Future<void> markAllRead() async {
    final before = state;
    if (state.unread == 0 && state.items.every((n) => n.read)) return;
    emit(state.copyWith(items: [for (final n in state.items) n.asRead()], unread: 0));
    try {
      await _repo.markAllRead();
    } catch (_) {
      if (!isClosed) emit(before);
    }
  }

  /// On sign-out: nothing from this account may linger in memory.
  void clear() {
    stopPolling();
    emit(const NotificationsState());
  }

  @override
  Future<void> close() {
    stopPolling();
    return super.close();
  }
}
