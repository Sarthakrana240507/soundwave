import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../domain/auth.dart';

enum AuthStatus { unknown, authenticated, unauthenticated }

sealed class AuthEvent extends Equatable {
  const AuthEvent();
  @override
  List<Object?> get props => [];
}

class AuthStarted extends AuthEvent {
  const AuthStarted();
}

class AuthSignedIn extends AuthEvent {
  const AuthSignedIn(this.user);
  final AppUser user;
  @override
  List<Object?> get props => [user];
}

class AuthLogoutRequested extends AuthEvent {
  const AuthLogoutRequested();
}

/// The API client reported that the refresh token was rejected.
class AuthSessionExpired extends AuthEvent {
  const AuthSessionExpired();
}

class AuthUserUpdated extends AuthEvent {
  const AuthUserUpdated(this.user);
  final AppUser user;
  @override
  List<Object?> get props => [user];
}

class AuthState extends Equatable {
  const AuthState._(this.status, this.user);
  const AuthState.unknown() : this._(AuthStatus.unknown, null);
  const AuthState.authenticated(AppUser user) : this._(AuthStatus.authenticated, user);
  const AuthState.unauthenticated() : this._(AuthStatus.unauthenticated, null);
  final AuthStatus status;
  final AppUser? user;
  @override
  List<Object?> get props => [status, user];
}

class AuthBloc extends Bloc<AuthEvent, AuthState> {
  AuthBloc(this._repo, {this.onSignedOut}) : super(const AuthState.unknown()) {
    on<AuthStarted>((e, emit) async {
      try {
        final user = await _repo.restore();
        emit(user == null ? const AuthState.unauthenticated() : AuthState.authenticated(user));
      } catch (_) {
        emit(const AuthState.unauthenticated());
      }
    });
    on<AuthSignedIn>((e, emit) => emit(AuthState.authenticated(e.user)));
    on<AuthUserUpdated>((e, emit) => emit(AuthState.authenticated(e.user)));
    on<AuthSessionExpired>((e, emit) {
      onSignedOut?.call();
      emit(const AuthState.unauthenticated());
    });
    on<AuthLogoutRequested>((e, emit) async {
      onSignedOut?.call();
      await _repo.logout();
      emit(const AuthState.unauthenticated());
    });
  }

  final AuthRepository _repo;

  /// Lets the app stop playback / clear per-user caches when the session ends.
  final void Function()? onSignedOut;
}
