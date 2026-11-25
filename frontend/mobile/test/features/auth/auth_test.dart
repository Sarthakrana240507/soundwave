import 'package:bloc_test/bloc_test.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';
import 'package:soundwave_mobile/core/error/app_exception.dart';
import 'package:soundwave_mobile/config/router.dart';
import 'package:soundwave_mobile/features/authentication/domain/auth.dart';
import 'package:soundwave_mobile/features/authentication/presentation/bloc/auth_bloc.dart';
import 'package:soundwave_mobile/features/authentication/presentation/bloc/auth_forms.dart';
import 'package:soundwave_mobile/features/authentication/presentation/validators.dart';

import '../../helpers.dart';

void main() {
  late MockAuthRepository repo;
  setUp(() => repo = MockAuthRepository());

  group('AuthBloc', () {
    blocTest<AuthBloc, AuthState>(
      'restores a stored session',
      build: () {
        when(() => repo.restore()).thenAnswer((_) async => testUser);
        return AuthBloc(repo);
      },
      act: (b) => b.add(const AuthStarted()),
      expect: () => [const AuthState.authenticated(testUser)],
    );

    blocTest<AuthBloc, AuthState>(
      'no stored session => unauthenticated',
      build: () {
        when(() => repo.restore()).thenAnswer((_) async => null);
        return AuthBloc(repo);
      },
      act: (b) => b.add(const AuthStarted()),
      expect: () => [const AuthState.unauthenticated()],
    );

    blocTest<AuthBloc, AuthState>(
      'a failing restore never leaves the app stuck on the splash screen',
      build: () {
        when(() => repo.restore()).thenThrow(const AppException('NETWORK', 'offline'));
        return AuthBloc(repo);
      },
      act: (b) => b.add(const AuthStarted()),
      expect: () => [const AuthState.unauthenticated()],
    );

    blocTest<AuthBloc, AuthState>(
      'sign-in then logout clears the session and tells the app to stop playback',
      build: () {
        when(() => repo.logout()).thenAnswer((_) async {});
        return AuthBloc(repo, onSignedOut: () => signedOut++);
      },
      act: (b) => b
        ..add(const AuthSignedIn(testUser))
        ..add(const AuthLogoutRequested()),
      expect: () => [const AuthState.authenticated(testUser), const AuthState.unauthenticated()],
      verify: (_) {
        verify(() => repo.logout()).called(1);
        expect(signedOut, 1);
      },
      tearDown: () => signedOut = 0,
    );

    blocTest<AuthBloc, AuthState>(
      'a rejected refresh token signs the user out without calling the server',
      build: () => AuthBloc(repo, onSignedOut: () => signedOut++),
      seed: () => const AuthState.authenticated(testUser),
      act: (b) => b.add(const AuthSessionExpired()),
      expect: () => [const AuthState.unauthenticated()],
      verify: (_) {
        verifyNever(() => repo.logout());
        expect(signedOut, 1);
      },
      tearDown: () => signedOut = 0,
    );
  });

  group('LoginCubit', () {
    blocTest<LoginCubit, AuthFormState>(
      'success hands the user to the app',
      build: () {
        when(() => repo.login('a@b.co', 'pw')).thenAnswer((_) async => testUser);
        return LoginCubit(repo, onUser: (u) => got = u);
      },
      act: (c) => c.submit('  a@b.co ', 'pw'),
      expect: () => [const AuthFormState(status: FormStatus.submitting), const AuthFormState(status: FormStatus.success)],
      verify: (_) => expect(got, testUser),
    );

    blocTest<LoginCubit, AuthFormState>(
      'surfaces the error and its code (so the UI can offer "resend verification")',
      build: () {
        when(() => repo.login(any(), any())).thenThrow(const AppException('EMAIL_NOT_VERIFIED', 'Please verify your email before signing in', status: 403));
        return LoginCubit(repo, onUser: (_) => fail('must not sign in'));
      },
      act: (c) => c.submit('a@b.co', 'pw'),
      expect: () => [
        const AuthFormState(status: FormStatus.submitting),
        const AuthFormState(status: FormStatus.failure, error: 'Please verify your email before signing in', errorCode: 'EMAIL_NOT_VERIFIED'),
      ],
    );

    blocTest<LoginCubit, AuthFormState>(
      'resend keeps the error visible and adds a confirmation',
      build: () {
        when(() => repo.resendVerification(any())).thenAnswer((_) async {});
        return LoginCubit(repo, onUser: (_) {});
      },
      seed: () => const AuthFormState(status: FormStatus.failure, error: 'verify', errorCode: 'EMAIL_NOT_VERIFIED'),
      act: (c) => c.resend('a@b.co'),
      expect: () => [
        const AuthFormState(status: FormStatus.failure, error: 'verify', errorCode: 'EMAIL_NOT_VERIFIED', info: 'Verification email sent. Check your inbox.'),
      ],
    );

    blocTest<LoginCubit, AuthFormState>(
      'google sign-in uses the same success path',
      build: () {
        when(() => repo.loginWithGoogle()).thenAnswer((_) async => testUser);
        return LoginCubit(repo, onUser: (u) => got = u);
      },
      act: (c) => c.google(),
      expect: () => [const AuthFormState(status: FormStatus.submitting), const AuthFormState(status: FormStatus.success)],
    );
  });

  group('RegisterCubit / ForgotPasswordCubit', () {
    test('register remembers the demo inbox address only when the server is running its demo inbox', () async {
      when(
        () => repo.register(email: 'd@x.io', password: 'Passw0rd1', displayName: 'Demo'),
      ).thenAnswer((_) async => (user: newUser, verificationEmailSent: true, demoInboxUrl: 'http://localhost:4000/__demo/mail'));
      final c = RegisterCubit(repo);
      await c.submit(name: 'Demo', email: 'd@x.io', password: 'Passw0rd1');
      expect(c.demoInboxUrl, 'http://localhost:4000/__demo/mail');
      when(
        () => repo.register(email: 'r@x.io', password: 'Passw0rd1', displayName: 'Real'),
      ).thenAnswer((_) async => (user: newUser, verificationEmailSent: true, demoInboxUrl: null));
      final real = RegisterCubit(repo);
      await real.submit(name: 'Real', email: 'r@x.io', password: 'Passw0rd1');
      expect(real.demoInboxUrl, isNull);
    });

    test('register remembers the email and whether the verification mail went out', () async {
      when(
        () => repo.register(email: 'n@x.io', password: 'Passw0rd1', displayName: 'New'),
      ).thenAnswer((_) async => (user: newUser, verificationEmailSent: false, demoInboxUrl: null));
      final c = RegisterCubit(repo);
      await c.submit(name: ' New ', email: ' n@x.io ', password: 'Passw0rd1');
      expect(c.state.status, FormStatus.success);
      expect(c.registeredEmail, 'n@x.io');
      expect(c.verificationEmailSent, isFalse);
    });

    test('register reports duplicates', () async {
      when(
        () => repo.register(
          email: any(named: 'email'),
          password: any(named: 'password'),
          displayName: any(named: 'displayName'),
        ),
      ).thenThrow(const AppException('EMAIL_IN_USE', 'An account with this email already exists', status: 409));
      final c = RegisterCubit(repo);
      await c.submit(name: 'A', email: 'a@b.co', password: 'Passw0rd1');
      expect(c.state.error, contains('already exists'));
    });

    test('forgot password succeeds and fails visibly', () async {
      when(() => repo.forgotPassword('a@b.co')).thenAnswer((_) async {});
      final ok = ForgotPasswordCubit(repo);
      await ok.submit('a@b.co');
      expect(ok.state.status, FormStatus.success);
      when(() => repo.forgotPassword('x@y.zz')).thenThrow(const AppException('NETWORK', 'offline'));
      final bad = ForgotPasswordCubit(repo);
      await bad.submit('x@y.zz');
      expect(bad.state.status, FormStatus.failure);
    });
  });

  group('validators (mirror the server policy)', () {
    test('email', () {
      expect(validateEmail('a@b.co'), isNull);
      expect(validateEmail(' a@b.co '), isNull);
      for (final bad in ['', 'nope', 'a@b', '@b.co', 'a b@c.de']) {
        expect(validateEmail(bad), isNotNull, reason: bad);
      }
      expect(validateEmail(null), isNotNull);
    });
    test('password', () {
      expect(validatePassword('Passw0rd1'), isNull);
      expect(validatePassword('short1A'), 'At least 8 characters');
      expect(validatePassword('alllowercase1'), 'Add an uppercase letter');
      expect(validatePassword('ALLUPPERCASE1'), 'Add a lowercase letter');
      expect(validatePassword('NoDigitsHere'), 'Add a digit');
    });
    test('name', () {
      expect(validateName('Ana'), isNull);
      expect(validateName('  '), isNotNull);
      expect(validateName('x' * 61), isNotNull);
    });
  });

  group('route guard', () {
    test('unknown auth shows the splash from anywhere', () {
      expect(authRedirect(AuthStatus.unknown, '/home'), '/splash');
      expect(authRedirect(AuthStatus.unknown, '/splash'), isNull);
    });
    test('signed-out users can only see auth screens', () {
      expect(authRedirect(AuthStatus.unauthenticated, '/home'), '/login');
      expect(authRedirect(AuthStatus.unauthenticated, '/album/1'), '/login');
      for (final p in ['/login', '/register', '/forgot', '/verify']) {
        expect(authRedirect(AuthStatus.unauthenticated, p), isNull);
      }
    });
    test('signed-in users are moved off auth/splash screens and can reach the app', () {
      expect(authRedirect(AuthStatus.authenticated, '/login'), '/home');
      expect(authRedirect(AuthStatus.authenticated, '/splash'), '/home');
      expect(authRedirect(AuthStatus.authenticated, '/search'), isNull);
      expect(authRedirect(AuthStatus.authenticated, '/player'), isNull);
    });
  });
}

int signedOut = 0;
dynamic got;
const newUser = AppUser(id: 'u2', email: 'n@x.io', emailVerified: false, displayName: 'New', role: 'user', plan: 'free');
