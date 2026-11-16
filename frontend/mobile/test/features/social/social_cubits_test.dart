import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';
import 'package:soundwave_mobile/core/error/app_exception.dart';
import 'package:soundwave_mobile/features/music/domain/entities.dart';
import 'package:soundwave_mobile/features/social/data/social_repository_impl.dart';
import 'package:soundwave_mobile/features/social/domain/social.dart';
import 'package:soundwave_mobile/features/social/presentation/bloc/social_cubits.dart';

class MockSocial extends Mock implements SocialRepository {}

const ana = PublicUser(id: 'u2', displayName: 'Ana');
ActivityItem act(int n) => ActivityItem(id: 'a$n', type: 'played', at: DateTime.utc(2026, 6, 1), user: ana, target: ActivityTarget(type: 'song', id: 's$n', title: 'Song $n', subtitle: 'Aurora'));
Profile profile({bool following = false, bool locked = false, bool self = false, int followers = 5}) =>
    Profile(user: ana, isSelf: self, isFollowing: following, locked: locked, followerCount: followers);

void main() {
  late MockSocial repo;
  setUp(() => repo = MockSocial());

  group('FeedCubit', () {
    test('loads the first page, then appends the next and stops at the end', () async {
      when(() => repo.feed()).thenAnswer((_) async => Paged([act(1), act(2)], 'c1'));
      when(() => repo.feed(cursor: 'c1')).thenAnswer((_) async => Paged([act(3)], null));
      final c = FeedCubit(repo);
      await c.load();
      expect(c.state.items, hasLength(2));
      await c.loadMore();
      expect(c.state.items.map((a) => a.id), ['a1', 'a2', 'a3']);
      await c.loadMore();
      verify(() => repo.feed(cursor: 'c1')).called(1);
    });

    test('a failed refresh keeps what the user was already looking at', () async {
      when(() => repo.feed()).thenAnswer((_) async => Paged([act(1)], null));
      final c = FeedCubit(repo);
      await c.load();
      when(() => repo.feed()).thenThrow(const AppException('NETWORK', 'offline'));
      await c.load();
      expect(c.state.items, hasLength(1));
      expect(c.state.error?.code, 'NETWORK');
    });

    test('concurrent loadMore calls fetch the page once', () async {
      when(() => repo.feed()).thenAnswer((_) async => Paged([act(1)], 'c1'));
      final gate = Completer<Paged<ActivityItem>>();
      when(() => repo.feed(cursor: 'c1')).thenAnswer((_) => gate.future);
      final c = FeedCubit(repo);
      await c.load();
      final a = c.loadMore();
      final b = c.loadMore();
      gate.complete(Paged([act(2)], null));
      await Future.wait([a, b]);
      verify(() => repo.feed(cursor: 'c1')).called(1);
    });
  });

  group('ProfileCubit', () {
    setUp(() {
      when(() => repo.publicPlaylists(any())).thenAnswer((_) async => const []);
      when(() => repo.activity(any(), limit: any(named: 'limit'))).thenAnswer((_) async => Paged([act(1)], null));
    });

    test('loads profile, playlists and recent activity together', () async {
      when(() => repo.profile('u2')).thenAnswer((_) async => profile());
      final c = ProfileCubit(repo, 'u2');
      await c.load();
      expect(c.state.profile!.user.displayName, 'Ana');
      expect(c.state.activity, hasLength(1));
      expect(c.state.loading, isFalse);
    });

    test('a private profile we cannot see requests nothing beyond the header', () async {
      when(() => repo.profile('u2')).thenAnswer((_) async => profile(locked: true));
      final c = ProfileCubit(repo, 'u2');
      await c.load();
      expect(c.state.profile!.locked, isTrue);
      verifyNever(() => repo.publicPlaylists(any()));
      verifyNever(() => repo.activity(any(), limit: any(named: 'limit')));
    });

    test('follow is optimistic and bumps the follower count', () async {
      when(() => repo.profile('u2')).thenAnswer((_) async => profile());
      final gate = Completer<bool>();
      when(() => repo.setFollowed('u2', true)).thenAnswer((_) => gate.future);
      final c = ProfileCubit(repo, 'u2');
      await c.load();
      final f = c.toggleFollow();
      expect(c.state.profile!.isFollowing, isTrue);
      expect(c.state.profile!.followerCount, 6);
      gate.complete(true);
      await f;
      expect(c.state.profile!.isFollowing, isTrue);
    });

    test('a rejected follow reverts and explains', () async {
      when(() => repo.profile('u2')).thenAnswer((_) async => profile());
      when(() => repo.setFollowed('u2', true)).thenThrow(const AppException('NETWORK', "Can't reach the server."));
      final c = ProfileCubit(repo, 'u2');
      await c.load();
      await c.toggleFollow();
      expect(c.state.profile!.isFollowing, isFalse);
      expect(c.state.profile!.followerCount, 5);
      expect(c.state.notice, "Can't reach the server.");
    });

    test('double-tapping follow sends one request', () async {
      when(() => repo.profile('u2')).thenAnswer((_) async => profile());
      final gate = Completer<bool>();
      when(() => repo.setFollowed(any(), any())).thenAnswer((_) => gate.future);
      final c = ProfileCubit(repo, 'u2');
      await c.load();
      final a = c.toggleFollow();
      final b = c.toggleFollow();
      gate.complete(true);
      await Future.wait([a, b]);
      verify(() => repo.setFollowed('u2', true)).called(1);
      expect(c.state.profile!.isFollowing, isTrue);
    });

    test('you cannot follow yourself', () async {
      when(() => repo.profile('u1')).thenAnswer((_) async => profile(self: true));
      final c = ProfileCubit(repo, 'u1');
      await c.load();
      await c.toggleFollow();
      verifyNever(() => repo.setFollowed(any(), any()));
    });

    test('following a private profile reloads it so its content unlocks', () async {
      var calls = 0;
      when(() => repo.profile('u2')).thenAnswer((_) async => calls++ == 0 ? profile(locked: true) : profile(following: true));
      when(() => repo.setFollowed('u2', true)).thenAnswer((_) async => true);
      final c = ProfileCubit(repo, 'u2');
      await c.load();
      await c.toggleFollow();
      expect(c.state.profile!.locked, isFalse);
      expect(c.state.activity, hasLength(1));
    });
  });

  group('parsing server payloads', () {
    test('activity item', () {
      final a = activityFrom({
        'id': 'a1', 'type': 'liked', 'at': '2026-06-01T10:00:00.000Z',
        'user': {'id': 'u2', 'displayName': 'Ana', 'username': 'ana', 'avatarUrl': null},
        'target': {'type': 'song', 'id': 's1', 'title': 'Alpha', 'subtitle': 'Aurora'},
      });
      expect((a.type, a.user.username, a.target.title, a.target.subtitle), ('liked', 'ana', 'Alpha', 'Aurora'));
      expect(a.at, DateTime.utc(2026, 6, 1, 10));
    });

    test('a locked profile has no counts and still parses', () {
      final p = profileFrom({'id': 'u2', 'displayName': 'Ana', 'username': null, 'avatarUrl': null, 'isSelf': false, 'isFollowing': false, 'locked': true});
      expect((p.locked, p.followerCount, p.bio), (true, 0, null));
    });
  });
}
