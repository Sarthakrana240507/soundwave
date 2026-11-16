import 'package:flutter_test/flutter_test.dart';
import 'package:soundwave_mobile/features/social/domain/activity_text.dart';
import 'package:soundwave_mobile/features/social/domain/social.dart';

ActivityItem item(String type, {String targetType = 'song', String id = '507f1f77bcf86cd799439011', String title = 'Alpha'}) => ActivityItem(
      id: 'a', type: type, at: DateTime.utc(2026, 6, 1), user: const PublicUser(id: 'u', displayName: 'Ana'), target: ActivityTarget(type: targetType, id: id, title: title),
    );

void main() {
  test('describes each activity in plain words', () {
    expect(describeActivity(item('played')), 'listened to Alpha');
    expect(describeActivity(item('liked')), 'liked Alpha');
    expect(describeActivity(item('followed', targetType: 'user', title: 'Bo')), 'started following Bo');
    expect(describeActivity(item('created_playlist', targetType: 'playlist', title: 'Road trip')), 'created the playlist Road trip');
    expect(describeActivity(item('joined_room')), 'joined a listening room');
  });

  test('an event type we do not know yet is shown neutrally, never as a raw enum', () {
    expect(describeActivity(item('brand_new_thing')), 'interacted with Alpha');
  });

  group('routeForTarget', () {
    test('albums, artists, playlists and users open their pages', () {
      const id = '507f1f77bcf86cd799439011';
      expect(routeForTarget(const ActivityTarget(type: 'album', id: id, title: 'x')), '/album/$id');
      expect(routeForTarget(const ActivityTarget(type: 'artist', id: id, title: 'x')), '/artist/$id');
      expect(routeForTarget(const ActivityTarget(type: 'playlist', id: id, title: 'x')), '/playlist/$id');
      expect(routeForTarget(const ActivityTarget(type: 'user', id: id, title: 'x')), '/user/$id');
    });
    test('songs have no page, and malformed ids never become routes', () {
      expect(routeForTarget(const ActivityTarget(type: 'song', id: '507f1f77bcf86cd799439011', title: 'x')), isNull);
      expect(routeForTarget(const ActivityTarget(type: 'album', id: '../settings', title: 'x')), isNull);
    });
  });

  group('timeAgo', () {
    final now = DateTime.utc(2026, 6, 10, 12);
    String ago(Duration d) => timeAgo(now.subtract(d), now: now);
    test('buckets', () {
      expect(ago(const Duration(seconds: 10)), 'just now');
      expect(ago(const Duration(minutes: 5)), '5 min ago');
      expect(ago(const Duration(hours: 3)), '3 h ago');
      expect(ago(const Duration(days: 2)), '2 d ago');
      expect(ago(const Duration(days: 21)), '3 wk ago');
      expect(ago(const Duration(days: 90)), '2026-03-12');
    });
    test('a timestamp slightly in the future (clock skew) reads as "just now", not negative', () {
      expect(timeAgo(now.add(const Duration(seconds: 30)), now: now), 'just now');
    });
  });
}
