import 'dart:async';
import 'dart:convert';

import '../../../core/error/app_exception.dart';
import '../../music/data/mappers.dart';
import '../../music/domain/entities.dart';
import '../../player/domain/playback.dart';
import '../domain/downloads.dart';

class EnqueueResult {
  const EnqueueResult({required this.added, required this.alreadyDownloaded, required this.skipped});
  final int added;
  final int alreadyDownloaded;
  /// Songs the server dropped (removed/unavailable) or whose details we could not load.
  final int skipped;
}

class SyncSummary {
  const SyncSummary({required this.renewed, required this.removed});
  final int renewed;
  final int removed;
}

/// Offline copies of songs for the signed-in user.
///
/// Rules this class enforces:
///  * The server authorises every download (plan, quota, content); nothing is downloaded on the client's say-so.
///  * Copies are bound to a user. Another account on the same device never sees or plays them.
///  * A copy plays only while its license is valid; [sync] renews it, or tells us to delete it.
///  * Transfers resume from the bytes already on disk; an expired signed URL is re-authorised once, automatically.
class DownloadManager implements LocalMediaResolver {
  DownloadManager({
    required DownloadRemote remote,
    required DownloadStore store,
    required DownloadTransport transport,
    required Future<Song> Function(String songId) songLookup,
    required this.deviceId,
    DateTime Function()? now,
    this.concurrency = 2,
  })  : _remote = remote,
        _store = store,
        _transport = transport,
        _lookup = songLookup,
        _now = now ?? DateTime.now;

  final DownloadRemote _remote;
  final DownloadStore _store;
  final DownloadTransport _transport;
  final Future<Song> Function(String) _lookup;
  final DateTime Function() _now;
  final String deviceId;
  final int concurrency;

  String? _user;
  final Map<String, DownloadItem> _items = {};
  final Set<String> _pendingRemovals = {};
  final Map<String, CancelSignal> _cancels = {};
  final Map<String, Future<void>> _runs = {};
  final _changes = StreamController<List<DownloadItem>>.broadcast();
  Future<void> _writeChain = Future.value();
  final Map<String, int> _lastEmitted = {};

  List<DownloadItem> get items => List.unmodifiable(_items.values);
  Stream<List<DownloadItem>> get changes => _changes.stream;
  bool get hasUser => _user != null;
  DownloadItem? item(String songId) => _items[songId];

  // ---------------------------------------------------------------- user binding

  /// Switch accounts: stop transfers, then load that user's index (or nothing when signed out).
  Future<void> bindUser(String? userId) async {
    if (userId == _user) return;
    await _stopAll();
    _user = userId;
    _items.clear();
    _pendingRemovals.clear();
    if (userId != null) await _load(userId);
    _emit();
  }

  Future<void> _stopAll() async {
    for (final c in _cancels.values) {
      c.cancel();
    }
    await Future.wait(_runs.values.toList());
    await _writeChain;
  }

  Future<void> _load(String user) async {
    final raw = await _store.readIndex(user);
    if (raw == null) return;
    try {
      final j = jsonDecode(raw) as Map<String, dynamic>;
      for (final e in (j['items'] as List? ?? const [])) {
        final m = e as Map<String, dynamic>;
        final song = songFrom(m['song'] as Map<String, dynamic>);
        var status = DownloadStatus.values.asNameMap()[m['status']] ?? DownloadStatus.paused;
        // We were killed mid-transfer: don't silently resume on mobile data; let the user choose.
        if (status == DownloadStatus.downloading || status == DownloadStatus.queued) status = DownloadStatus.paused;
        _items[song.id] = DownloadItem(
          song: song, downloadId: m['downloadId'] as String, status: status, receivedBytes: (m['received'] as num?)?.toInt() ?? 0,
          totalBytes: (m['total'] as num?)?.toInt(), licenseExpiresAt: DateTime.tryParse(m['license'] as String? ?? ''),
          error: m['error'] as String?, fileName: m['fileName'] as String?, completeReported: m['completeReported'] as bool? ?? false,
        );
      }
      _pendingRemovals.addAll(((j['pendingRemovals'] as List?) ?? const []).cast<String>());
    } catch (_) {
      // A corrupt index must not brick the feature; the files stay on disk but are no longer referenced.
      _items.clear();
    }
  }

  void _persist() {
    final user = _user;
    if (user == null) return;
    final json = jsonEncode({
      'items': [
        for (final i in _items.values)
          {
            'song': songToJson(i.song), 'downloadId': i.downloadId, 'status': i.status.name, 'received': i.receivedBytes, 'total': i.totalBytes,
            'license': i.licenseExpiresAt?.toIso8601String(), 'error': i.error, 'fileName': i.fileName, 'completeReported': i.completeReported,
          }
      ],
      'pendingRemovals': _pendingRemovals.toList(),
    });
    _writeChain = _writeChain.then((_) => _store.writeIndex(user, json)).catchError((_) {});
  }

  void _emit() {
    if (!_changes.isClosed) _changes.add(items);
  }

  void _update(String songId, DownloadItem Function(DownloadItem) f, {bool persist = true}) {
    final cur = _items[songId];
    if (cur == null) return;
    _items[songId] = f(cur);
    if (persist) _persist();
    _emit();
  }

  // ---------------------------------------------------------------- queueing

  /// Ask the server for permission, then queue what it allows. Throws [AppException] (e.g. PREMIUM_REQUIRED, QUOTA_EXCEEDED).
  Future<EnqueueResult> enqueue(DownloadTarget target, {List<Song> known = const []}) async {
    if (_user == null) throw const AppException('UNAUTHENTICATED', 'Sign in to download music.');
    final user = _user;
    final List<AuthorizedDownload> granted;
    try {
      granted = await _remote.authorize(target, deviceId: deviceId);
    } catch (e) {
      throw AppException.from(e);
    }
    if (_user != user) return const EnqueueResult(added: 0, alreadyDownloaded: 0, skipped: 0); // account switched mid-flight
    final byId = {for (final s in known) s.id: s};
    var added = 0, already = 0, skipped = 0;
    for (final g in granted) {
      final existing = _items[g.songId];
      if (existing != null && existing.status == DownloadStatus.completed && existing.licenseValid(_now())) {
        already++;
        continue;
      }
      Song? song = existing?.song ?? byId[g.songId];
      if (song == null) {
        try {
          song = await _lookup(g.songId);
        } catch (_) {
          skipped++;
          continue;
        }
      }
      _items[g.songId] = DownloadItem(
        song: song, downloadId: g.downloadId, status: DownloadStatus.queued, receivedBytes: existing?.receivedBytes ?? 0,
        totalBytes: g.sizeBytes ?? existing?.totalBytes, licenseExpiresAt: g.licenseExpiresAt, url: g.url, urlExpiresAt: g.urlExpiresAt,
        fileName: existing?.status == DownloadStatus.completed ? null : existing?.fileName,
      );
      added++;
    }
    _persist();
    _emit();
    _pump();
    return EnqueueResult(added: added, alreadyDownloaded: already, skipped: skipped);
  }

  void _pump() {
    if (_user == null) return;
    var running = _cancels.length;
    for (final i in _items.values.toList()) {
      if (running >= concurrency) break;
      if (i.status == DownloadStatus.queued && !_runs.containsKey(i.songId)) {
        running++;
        _start(i.songId);
      }
    }
  }

  void _start(String songId) {
    final cancel = CancelSignal();
    _cancels[songId] = cancel;
    final f = _run(songId, cancel).whenComplete(() {
      _cancels.remove(songId);
      _runs.remove(songId);
      _pump();
    });
    _runs[songId] = f;
  }

  // ---------------------------------------------------------------- one transfer

  Future<void> _run(String songId, CancelSignal cancel) async {
    final user = _user!;
    _update(songId, (i) => i.copyWith(status: DownloadStatus.downloading, clearError: true));
    var reauthorized = false;
    try {
      while (true) {
        var item = _items[songId];
        if (item == null || cancel.cancelled) throw const TransferException(TransferFailure.cancelled, 'cancelled');
        final fresh = item.url != null && item.urlExpiresAt != null && item.urlExpiresAt!.isAfter(_now().add(const Duration(seconds: 10)));
        if (!fresh) item = await _refreshUrl(item);
        final have = await _store.partSize(user, songId);
        try {
          final out = await _transport.fetch(
            item.url!, _store.partPath(user, songId),
            resumeFrom: have, cancel: cancel,
            onProgress: (received, total) {
              final cur = _items[songId];
              if (cur == null) return;
              final step = ((total ?? (1 << 20)) ~/ 100).clamp(1, 1 << 30); // ~1% granularity: at most ~100 UI updates per file
              if (received - (_lastEmitted[songId] ?? 0) < step && received != total) return;
              _lastEmitted[songId] = received;
              _update(songId, (i) => i.copyWith(receivedBytes: received, totalBytes: total), persist: false);
            },
          );
          final size = await _store.partSize(user, songId);
          if (size != out.totalBytes) {
            await _store.delete(user, songId); // never keep a truncated or oversized file
            _update(songId, (i) => i.copyWith(receivedBytes: 0));
            throw const TransferException(TransferFailure.incomplete, 'The download was incomplete. Try again.');
          }
          final name = await _store.finalize(user, songId, extension: _extensionFor(out.contentType));
          if (_items[songId] == null) {
            await _store.delete(user, songId, fileName: name); // removed while finishing
            return;
          }
          _update(songId, (i) => i.copyWith(status: DownloadStatus.completed, receivedBytes: size, totalBytes: size, fileName: name, clearError: true));
          unawaited(_report(songId, size));
          return;
        } on TransferException catch (e) {
          if (e.kind == TransferFailure.expired && !reauthorized) {
            reauthorized = true;
            _items[songId] = _items[songId]!.withoutUrl();
            continue; // loop: get a new signed URL, resume from the same byte
          }
          rethrow;
        }
      }
    } on TransferException catch (e) {
      final cur = _items[songId];
      if (cur == null) return;
      if (e.kind == TransferFailure.cancelled) {
        _update(songId, (i) => i.copyWith(status: DownloadStatus.paused));
      } else {
        _update(songId, (i) => i.copyWith(status: DownloadStatus.failed, error: e.message));
      }
    } catch (e) {
      if (_items.containsKey(songId)) _update(songId, (i) => i.copyWith(status: DownloadStatus.failed, error: AppException.from(e).message));
    } finally {
      _lastEmitted.remove(songId);
    }
  }

  Future<DownloadItem> _refreshUrl(DownloadItem item) async {
    final granted = await _remote.authorize(DownloadTarget.song(item.songId), deviceId: deviceId);
    final g = granted.firstWhere((x) => x.songId == item.songId, orElse: () => throw const AppException('NOT_FOUND', 'This song is no longer available.'));
    final next = item.copyWith(downloadId: g.downloadId, url: g.url, urlExpiresAt: g.urlExpiresAt, licenseExpiresAt: g.licenseExpiresAt, totalBytes: g.sizeBytes ?? item.totalBytes);
    _items[item.songId] = next;
    return next;
  }

  Future<void> _report(String songId, int size) async {
    final i = _items[songId];
    if (i == null) return;
    try {
      await _remote.complete(i.downloadId, size);
      _update(songId, (x) => x.copyWith(completeReported: true));
    } catch (_) {/* local copy is valid regardless; sync() retries the report */}
  }

  static String _extensionFor(String? contentType) {
    final t = (contentType ?? '').split(';').first.trim().toLowerCase();
    return switch (t) {
      'audio/mpeg' || 'audio/mp3' => 'mp3',
      'audio/mp4' || 'audio/aac' || 'audio/x-m4a' => 'm4a',
      'audio/ogg' || 'application/ogg' => 'ogg',
      'audio/wav' || 'audio/x-wav' || 'audio/wave' => 'wav',
      'audio/flac' || 'audio/x-flac' => 'flac',
      _ => 'audio',
    };
  }

  // ---------------------------------------------------------------- user actions

  Future<void> pause(String songId) async {
    final i = _items[songId];
    if (i == null || !i.isActive) return;
    final c = _cancels[songId];
    if (c != null) {
      c.cancel();
      await _runs[songId];
    } else {
      _update(songId, (x) => x.copyWith(status: DownloadStatus.paused));
    }
  }

  void resume(String songId) {
    final i = _items[songId];
    if (i == null || (i.status != DownloadStatus.paused && i.status != DownloadStatus.failed)) return;
    _update(songId, (x) => x.copyWith(status: DownloadStatus.queued, clearError: true));
    _pump();
  }

  void resumeAll() {
    for (final i in _items.values.toList()) {
      if (i.status == DownloadStatus.paused || i.status == DownloadStatus.failed) {
        _items[i.songId] = i.copyWith(status: DownloadStatus.queued, clearError: true);
      }
    }
    _persist();
    _emit();
    _pump();
  }

  /// Delete the local copy and release the device-quota slot on the server.
  Future<void> remove(String songId) async {
    final user = _user;
    final i = _items[songId];
    if (user == null || i == null) return;
    _cancels[songId]?.cancel();
    await _runs[songId];
    _items.remove(songId);
    _persist();
    _emit();
    await _store.delete(user, songId, fileName: i.fileName);
    try {
      await _remote.remove(i.downloadId);
    } catch (_) {
      _pendingRemovals.add(i.downloadId); // retried on next sync so the quota slot is not leaked
      _persist();
    }
  }

  Future<void> removeAll() async {
    final user = _user;
    if (user == null) return;
    await _stopAll();
    _items.clear();
    _pendingRemovals.clear();
    _persist();
    _emit();
    await _store.deleteAll(user);
    try {
      await _remote.removeAll(deviceId);
    } catch (_) {/* server-side records are reconciled by the next sync */}
  }

  // ---------------------------------------------------------------- licensing

  /// Run when online: renews licenses, deletes copies the server revoked (plan lapsed / song removed), retries pending reports.
  Future<SyncSummary> sync() async {
    final user = _user;
    if (user == null) return const SyncSummary(renewed: 0, removed: 0);
    for (final id in _pendingRemovals.toList()) {
      try {
        await _remote.remove(id);
        _pendingRemovals.remove(id);
      } catch (_) {/* keep for next time */}
    }
    final decisions = await _remote.sync(deviceId);
    var renewed = 0, removed = 0;
    for (final d in decisions) {
      final i = _items[d.songId];
      if (i == null) continue;
      if (d.keep) {
        renewed++;
        _items[d.songId] = i.copyWith(licenseExpiresAt: d.licenseExpiresAt);
      } else {
        removed++;
        _cancels[d.songId]?.cancel();
        await _runs[d.songId];
        _items.remove(d.songId);
        await _store.delete(user, d.songId, fileName: i.fileName);
      }
    }
    for (final i in _items.values.toList()) {
      if (i.status == DownloadStatus.completed && !i.completeReported && i.totalBytes != null) await _report(i.songId, i.totalBytes!);
    }
    _persist();
    _emit();
    return SyncSummary(renewed: renewed, removed: removed);
  }

  // ---------------------------------------------------------------- playback hook

  bool isDownloaded(String songId) {
    final i = _items[songId];
    return i != null && i.status == DownloadStatus.completed && i.fileName != null && i.licenseValid(_now());
  }

  /// Only the bound user's completed, in-license copies are playable offline.
  @override
  Future<String?> localPath(String songId) async {
    final user = _user;
    if (user == null || !isDownloaded(songId)) return null;
    return _store.pathOf(user, _items[songId]!.fileName!);
  }

  Future<void> dispose() async {
    await _stopAll();
    unawaited(_changes.close()); // listeners finish on their own; awaiting here can stall under fake-async test clocks
  }
}
