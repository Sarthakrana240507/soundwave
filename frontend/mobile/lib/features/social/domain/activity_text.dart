import 'social.dart';

/// "listened to Alpha", "followed Ana" — the sentence after the person's name. Unknown types degrade to something neutral
/// rather than showing a raw enum value.
String describeActivity(ActivityItem a) {
  final t = a.target.title;
  return switch (a.type) {
    'played' => 'listened to $t',
    'liked' => 'liked $t',
    'followed' => 'started following $t',
    'created_playlist' => 'created the playlist $t',
    'shared' => 'shared $t',
    'joined_room' => 'joined a listening room',
    _ => 'interacted with $t',
  };
}

/// Where tapping an activity should go, or null when there is nothing sensible to open.
String? routeForTarget(ActivityTarget t) {
  if (!RegExp(r'^[a-f\d]{24}$', caseSensitive: false).hasMatch(t.id)) return null;
  return switch (t.type) {
    'album' => '/album/${t.id}',
    'artist' => '/artist/${t.id}',
    'playlist' => '/playlist/${t.id}',
    'user' => '/user/${t.id}',
    _ => null, // songs play from their own tile; there is no song page
  };
}

String timeAgo(DateTime then, {DateTime? now}) {
  final d = (now ?? DateTime.now()).difference(then);
  if (d.isNegative || d.inSeconds < 45) return 'just now';
  if (d.inMinutes < 60) return '${d.inMinutes.clamp(1, 59)} min ago';
  if (d.inHours < 24) return '${d.inHours} h ago';
  if (d.inDays < 7) return '${d.inDays} d ago';
  if (d.inDays < 60) return '${d.inDays ~/ 7} wk ago';
  return '${then.year}-${then.month.toString().padLeft(2, '0')}-${then.day.toString().padLeft(2, '0')}';
}
