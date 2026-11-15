import 'dart:async';

import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../../core/error/app_exception.dart';
import '../../../music/domain/entities.dart';
import '../../data/download_manager.dart';
import '../../domain/downloads.dart';

/// UI-facing wrapper. [manager] is null where the platform has no private storage (web), and the feature then hides itself.
class DownloadsCubit extends Cubit<List<DownloadItem>> {
  DownloadsCubit(this.manager) : super(manager?.items ?? const []) {
    _sub = manager?.changes.listen(emit);
  }
  final DownloadManager? manager;
  StreamSubscription<List<DownloadItem>>? _sub;

  bool get supported => manager != null;

  DownloadItem? item(String songId) => state.where((i) => i.songId == songId).firstOrNull;
  bool has(String songId) => item(songId) != null;

  List<Song> get playable => [for (final i in state) if (i.status == DownloadStatus.completed && (manager?.isDownloaded(i.songId) ?? false)) i.song];

  int get storedBytes => state.fold(0, (a, i) => a + (i.status == DownloadStatus.completed ? (i.totalBytes ?? 0) : i.receivedBytes));

  /// Returns a short message for a snackbar. Throws [AppException] (PREMIUM_REQUIRED, QUOTA_EXCEEDED, …) for the caller to explain.
  Future<String> download(DownloadTarget target, {List<Song> known = const []}) async {
    final r = await manager!.enqueue(target, known: known);
    if (r.added == 0 && r.alreadyDownloaded > 0) return r.alreadyDownloaded == 1 ? 'Already downloaded' : 'Everything here is already downloaded';
    if (r.added == 0) return 'Nothing to download';
    return 'Downloading ${r.added} ${r.added == 1 ? 'song' : 'songs'}${r.skipped > 0 ? ' (${r.skipped} unavailable)' : ''}';
  }

  Future<void> pause(String songId) => manager!.pause(songId);
  void resume(String songId) => manager!.resume(songId);
  void resumeAll() => manager!.resumeAll();
  Future<void> remove(String songId) => manager!.remove(songId);
  Future<void> removeAll() => manager!.removeAll();

  /// Renew licenses / apply revocations. Returns a message, or throws [AppException] when offline.
  Future<String> sync() async {
    try {
      final s = await manager!.sync();
      if (s.removed > 0) return '${s.removed} ${s.removed == 1 ? 'download was' : 'downloads were'} removed (no longer available on your plan)';
      return 'Downloads are up to date';
    } catch (e) {
      throw AppException.from(e);
    }
  }

  @override
  Future<void> close() async {
    await _sub?.cancel();
    return super.close();
  }
}
