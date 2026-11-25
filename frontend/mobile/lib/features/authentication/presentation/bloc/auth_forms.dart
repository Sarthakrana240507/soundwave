import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../../core/error/app_exception.dart';
import '../../domain/auth.dart';

enum FormStatus { idle, submitting, success, failure }

class AuthFormState extends Equatable {
  const AuthFormState({this.status = FormStatus.idle, this.error, this.errorCode, this.info});
  final FormStatus status;
  final String? error;
  final String? errorCode;
  final String? info;
  bool get busy => status == FormStatus.submitting;
  @override
  List<Object?> get props => [status, error, errorCode, info];
}

class LoginCubit extends Cubit<AuthFormState> {
  LoginCubit(this._repo, {required this.onUser}) : super(const AuthFormState());
  final AuthRepository _repo;
  final void Function(AppUser user) onUser;

  Future<void> submit(String email, String password) => _run(() => _repo.login(email.trim(), password));
  Future<void> google() => _run(_repo.loginWithGoogle);

  Future<void> _run(Future<AppUser> Function() fn) async {
    emit(const AuthFormState(status: FormStatus.submitting));
    try {
      final user = await fn();
      emit(const AuthFormState(status: FormStatus.success));
      onUser(user);
    } catch (e) {
      final ex = AppException.from(e);
      emit(AuthFormState(status: FormStatus.failure, error: ex.message, errorCode: ex.code));
    }
  }

  Future<void> resend(String email) async {
    try {
      await _repo.resendVerification(email.trim());
      emit(AuthFormState(status: state.status, error: state.error, errorCode: state.errorCode, info: 'Verification email sent. Check your inbox.'));
    } catch (e) {
      emit(AuthFormState(status: FormStatus.failure, error: AppException.from(e).message));
    }
  }
}

class RegisterCubit extends Cubit<AuthFormState> {
  RegisterCubit(this._repo) : super(const AuthFormState());
  final AuthRepository _repo;
  String? registeredEmail;
  bool verificationEmailSent = false;

  /// Set only when the server runs its DEMO inbox (no real email is sent; the message is readable at this page).
  String? demoInboxUrl;

  Future<void> submit({required String name, required String email, required String password}) async {
    emit(const AuthFormState(status: FormStatus.submitting));
    try {
      final r = await _repo.register(email: email.trim(), password: password, displayName: name.trim());
      registeredEmail = r.user.email;
      verificationEmailSent = r.verificationEmailSent;
      demoInboxUrl = r.demoInboxUrl;
      emit(const AuthFormState(status: FormStatus.success));
    } catch (e) {
      final ex = AppException.from(e);
      emit(AuthFormState(status: FormStatus.failure, error: ex.message, errorCode: ex.code));
    }
  }
}

class ForgotPasswordCubit extends Cubit<AuthFormState> {
  ForgotPasswordCubit(this._repo) : super(const AuthFormState());
  final AuthRepository _repo;

  Future<void> submit(String email) async {
    emit(const AuthFormState(status: FormStatus.submitting));
    try {
      await _repo.forgotPassword(email.trim());
      emit(const AuthFormState(status: FormStatus.success));
    } catch (e) {
      emit(AuthFormState(status: FormStatus.failure, error: AppException.from(e).message));
    }
  }
}
