import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';
import 'package:soundwave_mobile/core/error/app_exception.dart';
import 'package:soundwave_mobile/core/network/api_client.dart';
import 'package:soundwave_mobile/features/authentication/domain/auth.dart';
import 'package:soundwave_mobile/features/settings/data/account_repository_impl.dart';
import 'package:soundwave_mobile/features/settings/domain/account.dart';
import 'package:soundwave_mobile/features/settings/presentation/bloc/settings_cubit.dart';

import '../../helpers.dart';

class MockAccount extends Mock implements AccountRepository {}

const me = AppUser(id: 'u1', email: 'a@b.co', emailVerified: true, displayName: 'Ana Test', role: 'user', plan: 'free', username: 'ana', bio: 'hi');

void main() {
  late MockAccount repo;
  late List<AppUser> pushed;
  SettingsCubit make() => SettingsCubit(repo, me, onUserChanged: pushed.add);

  setUpAll(() => registerFallbackValue(const NotificationPrefs()));
  setUp(() {
    repo = MockAccount();
    pushed = [];
  });

  group('validation (mirrors the server)', () {
    test('usernames', () {
      expect(validateUsername(''), isNull, reason: 'optional');
      expect(validateUsername('ana_99'), isNull);
      for (final bad in ['ab', 'Ana', 'has space', 'a' * 31, 'émile']) {
        expect(validateUsername(bad), isNotNull, reason: bad);
      }
    });
    test('display name and bio', () {
      expect(validateDisplayName('  '), isNotNull);
      expect(validateDisplayName('A' * 61), isNotNull);
      expect(validateDisplayName('Ana'), isNull);
      expect(validateBio('x' * 301), isNotNull);
      expect(validateBio('x' * 300), isNull);
    });
  });

  group('saveProfile', () {
    test('invalid input is rejected before any request', () async {
      final c = make();
      expect(await c.saveProfile(displayName: '', username: 'ana', bio: ''), 'Enter a name.');
      expect(await c.saveProfile(displayName: 'Ana', username: 'No!', bio: ''), isNotNull);
      verifyNever(() => repo.updateProfile(displayName: any(named: 'displayName'), username: any(named: 'username'), bio: any(named: 'bio')));
    });

    test('sends only what changed and publishes the updated user to the app', () async {
      when(() => repo.updateProfile(displayName: 'Ana B', username: null, bio: null)).thenAnswer((_) async => const AppUser(id: 'u1', email: 'a@b.co', emailVerified: true, displayName: 'Ana B', role: 'user', plan: 'free', username: 'ana', bio: 'hi'));
      final c = make();
      expect(await c.saveProfile(displayName: 'Ana B', username: 'ana', bio: 'hi'), isNull);
      expect(c.state.user.displayName, 'Ana B');
      expect(pushed.single.displayName, 'Ana B');
      expect(c.state.notice, 'Profile saved');
    });

    test('a taken username comes back as a message for the form, and nothing is published', () async {
      when(() => repo.updateProfile(displayName: any(named: 'displayName'), username: any(named: 'username'), bio: any(named: 'bio')))
          .thenThrow(const AppException('USERNAME_TAKEN', 'That username is already taken', status: 409));
      final c = make();
      expect(await c.saveProfile(displayName: 'Ana Test', username: 'taken_name', bio: 'hi'), 'That username is already taken');
      expect(pushed, isEmpty);
      expect(c.state.busy, isFalse);
      expect(c.state.user.username, 'ana');
    });
  });

  group('toggles', () {
    test('privacy flips immediately and is confirmed by the server', () async {
      final gate = Completer<AppUser>();
      when(() => repo.updateProfile(privateProfile: true)).thenAnswer((_) => gate.future);
      final c = make();
      final f = c.setPrivacy(privateProfile: true);
      expect(c.state.user.privateProfile, isTrue);
      gate.complete(const AppUser(id: 'u1', email: 'a@b.co', emailVerified: true, displayName: 'Ana Test', role: 'user', plan: 'free', privateProfile: true));
      await f;
      expect(pushed.single.privateProfile, isTrue);
    });

    test('a failed privacy change snaps back and says why', () async {
      when(() => repo.updateProfile(hideListeningActivity: true)).thenThrow(const AppException('NETWORK', "Can't reach the server."));
      final c = make();
      await c.setPrivacy(hideListeningActivity: true);
      expect(c.state.user.hideListeningActivity, isFalse);
      expect(c.state.notice, "Can't reach the server.");
      expect(c.state.noticeIsError, isTrue);
      expect(pushed, isEmpty);
    });

    test('notification preferences: optimistic, then confirmed', () async {
      const next = NotificationPrefs(follower: false);
      when(() => repo.setNotificationPrefs(next)).thenAnswer((_) async => const AppUser(id: 'u1', email: 'a@b.co', emailVerified: true, displayName: 'Ana Test', role: 'user', plan: 'free', prefs: next));
      final c = make();
      await c.setPrefs(next);
      expect(c.state.user.prefs.follower, isFalse);
      expect(pushed.single.prefs.follower, isFalse);
    });

    test('a failed preference change restores the old value', () async {
      when(() => repo.setNotificationPrefs(any())).thenThrow(const AppException('NETWORK', 'offline'));
      final c = make();
      await c.setPrefs(const NotificationPrefs(email: false));
      expect(c.state.user.prefs.email, isTrue);
    });
  });

  group('deleteAccount', () {
    test('true only when the server confirms', () async {
      when(() => repo.deleteAccount()).thenAnswer((_) async {});
      expect(await make().deleteAccount(), isTrue);
    });
    test('a failure keeps the account and reports why', () async {
      when(() => repo.deleteAccount()).thenThrow(const AppException('SERVER', 'Something went wrong'));
      final c = make();
      expect(await c.deleteAccount(), isFalse);
      expect(c.state.busy, isFalse);
      expect(c.state.notice, 'Something went wrong');
    });
  });

  group('AccountRepositoryImpl request shaping', () {
    test('sends only provided fields; privacy is nested exactly as the strict server schema expects', () async {
      final a = FakeAdapter((_) => okJson({'id': 'u1', 'email': 'a@b.co', 'displayName': 'Ana', 'privacy': {'hideListeningActivity': true, 'privateProfile': false}, 'notificationPrefs': {'push': false}}));
      final api = _client(a);
      final u = await AccountRepositoryImpl(api).updateProfile(bio: 'new', hideListeningActivity: true);
      expect(a.calls.single.data, {'bio': 'new', 'privacy': {'hideListeningActivity': true}});
      expect(u.hideListeningActivity, isTrue);
      expect(u.prefs.push, isFalse);
      expect(u.prefs.email, isTrue, reason: 'missing prefs default to on');
    });
  });
}

ApiClient _client(FakeAdapter a) => ApiClient(MemoryTokenStore(), dio: Dio(BaseOptions(baseUrl: 'http://t/api/v1'))..httpClientAdapter = a);
