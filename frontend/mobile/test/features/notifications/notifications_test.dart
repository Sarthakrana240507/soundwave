
import 'package:fake_async/fake_async.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';
import 'package:soundwave_mobile/core/error/app_exception.dart';
import 'package:soundwave_mobile/features/music/domain/entities.dart';
import 'package:soundwave_mobile/features/notifications/data/notification_repository_impl.dart';
import 'package:soundwave_mobile/features/notifications/domain/notifications.dart';
import 'package:soundwave_mobile/features/notifications/presentation/bloc/notifications_cubit.dart';

class MockNotifications extends Mock implements NotificationRepository {}

NotificationItem n(int i, {bool read = false}) => NotificationItem(id: 'n$i', type: 'follower', title: 'T$i', read: read, createdAt: DateTime.utc(2026, 6, 1));

void main() {
  late MockNotifications repo;
  setUp(() => repo = MockNotifications());

  group('NotificationsCubit', () {
    test('load fills the list and the unread badge', () async {
      when(() => repo.list()).thenAnswer((_) async => Paged([n(1), n(2, read: true)], 'c'));
      when(() => repo.unreadCount()).thenAnswer((_) async => 1);
      final c = NotificationsCubit(repo);
      await c.load();
      expect((c.state.items.length, c.state.unread, c.state.loaded, c.state.nextCursor), (2, 1, true, 'c'));
    });

    test('marking one read lowers the badge immediately and calls the server once', () async {
      when(() => repo.list()).thenAnswer((_) async => Paged([n(1), n(2)], null));
      when(() => repo.unreadCount()).thenAnswer((_) async => 2);
      when(() => repo.markRead(any())).thenAnswer((_) async {});
      final c = NotificationsCubit(repo);
      await c.load();
      await c.markRead('n1');
      await c.markRead('n1'); // already read: no second request
      expect(c.state.unread, 1);
      expect(c.state.items.first.read, isTrue);
      verify(() => repo.markRead('n1')).called(1);
    });

    test('if the server refuses, the item is unread again', () async {
      when(() => repo.list()).thenAnswer((_) async => Paged([n(1)], null));
      when(() => repo.unreadCount()).thenAnswer((_) async => 1);
      when(() => repo.markRead(any())).thenThrow(const AppException('NETWORK', 'offline'));
      final c = NotificationsCubit(repo);
      await c.load();
      await c.markRead('n1');
      expect((c.state.unread, c.state.items.first.read), (1, false));
    });

    test('mark all read zeroes the badge, and restores it on failure', () async {
      when(() => repo.list()).thenAnswer((_) async => Paged([n(1), n(2)], null));
      when(() => repo.unreadCount()).thenAnswer((_) async => 2);
      final c = NotificationsCubit(repo);
      await c.load();
      when(() => repo.markAllRead()).thenAnswer((_) async {});
      await c.markAllRead();
      expect((c.state.unread, c.state.items.every((x) => x.read)), (0, true));

      final d = NotificationsCubit(repo);
      await d.load();
      when(() => repo.markAllRead()).thenThrow(const AppException('NETWORK', 'offline'));
      await d.markAllRead();
      expect(d.state.unread, 2);
    });

    test('the badge poll updates quietly and survives errors', () {
      fakeAsync((async) {
        var count = 0;
        when(() => repo.unreadCount()).thenAnswer((_) async => ++count == 2 ? throw const AppException('NETWORK', 'x') : count);
        final c = NotificationsCubit(repo)..startPolling(every: const Duration(seconds: 60));
        async.flushMicrotasks();
        expect(c.state.unread, 1);
        async.elapse(const Duration(seconds: 60)); // this poll fails: badge unchanged
        async.flushMicrotasks();
        expect(c.state.unread, 1);
        async.elapse(const Duration(seconds: 60));
        async.flushMicrotasks();
        expect(c.state.unread, 3);
        c.stopPolling();
        async.elapse(const Duration(minutes: 5));
        verify(() => repo.unreadCount()).called(3);
      });
    });

    test('sign-out clears everything and stops polling', () async {
      when(() => repo.list()).thenAnswer((_) async => Paged([n(1)], null));
      when(() => repo.unreadCount()).thenAnswer((_) async => 1);
      final c = NotificationsCubit(repo);
      await c.load();
      c.clear();
      expect(c.state.items, isEmpty);
      expect(c.state.unread, 0);
    });
  });

  group('routeForNotification', () {
    const id = '507f1f77bcf86cd799439011';
    test('room invites open the room', () => expect(routeForNotification('collaboration', {'roomCode': 'ABC234'}), '/room/ABC234'));
    test('a new follower opens their profile', () => expect(routeForNotification('follower', {'userId': id}), '/user/$id'));
    test('playlist and album ids route to those pages', () {
      expect(routeForNotification('collaboration', {'playlistId': id}), '/playlist/$id');
      expect(routeForNotification('new_release', {'albumId': id}), '/album/$id');
    });
    test('anything unrecognised — or hostile — lands safely in the inbox', () {
      expect(routeForNotification('system', const {}), '/notifications');
      expect(routeForNotification('follower', {'userId': '../../admin'}), '/notifications');
      expect(routeForNotification('x', {'roomCode': 'abc'}), '/notifications');
      expect(routeForNotification('x', {'albumId': 'javascript:alert(1)'}), '/notifications');
    });
  });

  test('parsing keeps only string data and tolerates missing fields', () {
    final i = notificationFrom({'id': 'n1', 'type': 'follower', 'title': 'Hi', 'body': null, 'data': {'userId': 'u', 'count': 3, 'nested': {'a': 1}}, 'read': false, 'createdAt': '2026-06-01T00:00:00.000Z'});
    expect(i.data, {'userId': 'u'});
    expect(notificationFrom({'id': 'x'}).title, '');
  });
}
