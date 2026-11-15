import 'dart:async';

import 'package:soundwave_mobile/core/error/app_exception.dart';
import 'package:soundwave_mobile/features/downloads/domain/downloads.dart';

class MemoryStore implements DownloadStore {
  final Map<String, String> indexes = {};
  final Map<String, int> parts = {}; // "user/song" -> bytes
  final Map<String, String> files = {}; // "user/name"
  final List<String> deleted = [];
  String _k(String u, String s) => '$u/$s';

  @override
  Future<String?> readIndex(String userId) async => indexes[userId];
  @override
  Future<void> writeIndex(String userId, String json) async => indexes[userId] = json;
  @override
  String partPath(String userId, String songId) => '/mem/$userId/$songId.part';
  @override
  Future<int> partSize(String userId, String songId) async => parts[_k(userId, songId)] ?? 0;
  @override
  Future<String> finalize(String userId, String songId, {required String extension}) async {
    parts.remove(_k(userId, songId));
    final name = '$songId.$extension';
    files[_k(userId, name)] = '/mem/$userId/$name';
    return name;
  }

  @override
  Future<String?> pathOf(String userId, String fileName) async => files[_k(userId, fileName)];
  @override
  Future<void> delete(String userId, String songId, {String? fileName}) async {
    deleted.add(songId);
    parts.remove(_k(userId, songId));
    if (fileName != null) files.remove(_k(userId, fileName));
  }

  @override
  Future<void> deleteAll(String userId) async {
    parts.removeWhere((k, _) => k.startsWith('$userId/'));
    files.removeWhere((k, _) => k.startsWith('$userId/'));
  }
}

class FakeRemote implements DownloadRemote {
  final List<String> calls = [];
  final Map<String, int> sizes = {};
  Object? authorizeError;
  Object? completeError;
  Object? removeError;
  DateTime license = DateTime.utc(2030, 1, 1);
  DateTime urlExpiry = DateTime.utc(2099, 1, 1);
  int _n = 0;
  List<SyncDecision> Function(String deviceId)? syncScript;
  List<String> expand = const [];

  @override
  Future<List<AuthorizedDownload>> authorize(DownloadTarget target, {required String deviceId, String quality = 'normal'}) async {
    calls.add('authorize:${target.type}:${target.id}');
    if (authorizeError != null) throw authorizeError!;
    final ids = target.type == 'song' ? [target.id] : expand;
    return [
      for (final id in ids)
        AuthorizedDownload(downloadId: 'd-$id', songId: id, url: Uri.parse('https://x/$id?n=${++_n}'), urlExpiresAt: urlExpiry, licenseExpiresAt: license, sizeBytes: sizes[id] ?? 1000),
    ];
  }

  @override
  Future<void> complete(String downloadId, int sizeBytes) async {
    calls.add('complete:$downloadId:$sizeBytes');
    if (completeError != null) throw completeError!;
  }

  @override
  Future<List<SyncDecision>> sync(String deviceId) async {
    calls.add('sync');
    return syncScript?.call(deviceId) ?? const [];
  }

  @override
  Future<void> remove(String downloadId) async {
    calls.add('remove:$downloadId');
    if (removeError != null) throw removeError!;
  }

  @override
  Future<void> removeAll(String deviceId) async => calls.add('removeAll');
}

class TransferCall {
  TransferCall(this.url, this.resumeFrom);
  final Uri url;
  final int resumeFrom;
}

/// Writes into [MemoryStore] like a real transfer would. [script] decides what happens on each call.
class FakeTransport implements DownloadTransport {
  FakeTransport(this.store, this.user);
  final MemoryStore store;
  final String user;
  final List<TransferCall> calls = [];
  int active = 0;
  int maxActive = 0;
  Future<TransferOutcome> Function(TransferCall call, String songId, void Function(int) write, CancelSignal cancel)? script;

  @override
  Future<TransferOutcome> fetch(Uri url, String partPath, {required int resumeFrom, required void Function(int received, int? total) onProgress, required CancelSignal cancel}) async {
    final call = TransferCall(url, resumeFrom);
    calls.add(call);
    active++;
    if (active > maxActive) maxActive = active;
    final songId = partPath.split('/').last.replaceAll('.part', '');
    void write(int upTo) {
      store.parts['$user/$songId'] = upTo;
      onProgress(upTo, 1000);
    }

    try {
      if (script != null) return await script!(call, songId, write, cancel);
      write(1000);
      return const TransferOutcome(totalBytes: 1000, contentType: 'audio/mpeg');
    } finally {
      active--;
    }
  }
}

AppException premiumRequired() => const AppException('PREMIUM_REQUIRED', 'Offline downloads require a Premium plan', status: 403);
