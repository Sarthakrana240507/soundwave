import 'rooms.dart';

/// Pure sync logic, kept apart from sockets and audio so it can be tested exactly.

/// Estimate `serverTime - localTime` (ms) from several ping round-trips, trusting the one with the lowest RTT
/// (least queueing noise) and assuming the server stamped the reply halfway through it — the classic NTP estimate.
Future<int> estimateClockOffset(Future<int> Function() pingServerTime, {int Function()? nowMs, int samples = 5}) async {
  final now = nowMs ?? () => DateTime.now().millisecondsSinceEpoch;
  var bestRtt = 1 << 40;
  var offset = 0;
  for (var i = 0; i < samples; i++) {
    final t0 = now();
    final server = await pingServerTime();
    final t1 = now();
    final rtt = t1 - t0;
    if (rtt < bestRtt) {
      bestRtt = rtt;
      offset = server + (rtt ~/ 2) - t1;
    }
  }
  return offset;
}

/// What the local player must do so it matches the room.
class SyncPlan {
  const SyncPlan({this.stop = false, this.loadSong, this.seekToMs, this.setPlaying});
  /// Nothing should be playing.
  final bool stop;
  /// Load this song (starting at [seekToMs]).
  final RoomSong? loadSong;
  final int? seekToMs;
  /// Make the player playing/paused. Null means leave it as it is.
  final bool? setPlaying;

  bool get isNoop => !stop && loadSong == null && seekToMs == null && setPlaying == null;
}

class LocalPlayer {
  const LocalPlayer({this.songId, this.positionMs = 0, this.playing = false});
  final String? songId;
  final int positionMs;
  final bool playing;
}

const driftToleranceMs = 750;

/// The server is the clock. Compare it with the local player and say what to change — and only that, so we never
/// restart a track or stutter audio that is already in sync.
SyncPlan planSync({required RoomPlayback server, required int serverNowMs, required LocalPlayer local, int toleranceMs = driftToleranceMs}) {
  final song = server.song;
  if (song == null) return local.songId == null && !local.playing ? const SyncPlan() : const SyncPlan(stop: true);

  final target = server.targetMs(serverNowMs).clamp(0, song.durationSec * 1000);
  if (local.songId != song.id) return SyncPlan(loadSong: song, seekToMs: target, setPlaying: server.isPlaying);

  final drifted = (local.positionMs - target).abs() > toleranceMs;
  final stateDiffers = local.playing != server.isPlaying;
  if (!drifted && !stateDiffers) return const SyncPlan();
  return SyncPlan(seekToMs: drifted ? target : null, setPlaying: stateDiffers ? server.isPlaying : null);
}

/// A periodic nudge while both sides are playing: only correct larger wander than [planSync], to avoid audible seeking
/// for jitter the listener can't hear.
SyncPlan planDriftCorrection({required RoomPlayback server, required int serverNowMs, required LocalPlayer local, int toleranceMs = driftToleranceMs * 2}) {
  final song = server.song;
  if (song == null || !server.isPlaying || !local.playing || local.songId != song.id) return const SyncPlan();
  final target = server.targetMs(serverNowMs).clamp(0, song.durationSec * 1000);
  return (local.positionMs - target).abs() > toleranceMs ? SyncPlan(seekToMs: target) : const SyncPlan();
}
