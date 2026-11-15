import 'dart:async';

import 'package:equatable/equatable.dart';

import '../../music/domain/entities.dart';

enum DownloadStatus { queued, downloading, paused, completed, failed }

/// One song on this device. Persisted per user; `url` is transient (signed URLs live 5 minutes).
class DownloadItem extends Equatable {
  const DownloadItem({
    required this.song, required this.downloadId, this.status = DownloadStatus.queued, this.receivedBytes = 0, this.totalBytes,
    this.licenseExpiresAt, this.error, this.fileName, this.completeReported = false, this.url, this.urlExpiresAt,
  });

  final Song song;
  final String downloadId;
  final DownloadStatus status;
  final int receivedBytes;
  final int? totalBytes;
  final DateTime? licenseExpiresAt;
  final String? error;
  final String? fileName;
  /// Whether the server knows this copy finished (retried on sync if the report failed).
  final bool completeReported;
  final Uri? url;
  final DateTime? urlExpiresAt;

  String get songId => song.id;
  double? get progress => totalBytes == null || totalBytes == 0 ? null : (receivedBytes / totalBytes!).clamp(0, 1).toDouble();
  bool get isActive => status == DownloadStatus.queued || status == DownloadStatus.downloading;
  bool licenseValid(DateTime now) => licenseExpiresAt == null || licenseExpiresAt!.isAfter(now);

  DownloadItem withoutUrl() => DownloadItem(
        song: song, downloadId: downloadId, status: status, receivedBytes: receivedBytes, totalBytes: totalBytes, licenseExpiresAt: licenseExpiresAt,
        error: error, fileName: fileName, completeReported: completeReported,
      );

  DownloadItem copyWith({
    DownloadStatus? status, int? receivedBytes, int? totalBytes, DateTime? licenseExpiresAt, String? error, bool clearError = false,
    String? fileName, bool? completeReported, Uri? url, DateTime? urlExpiresAt, String? downloadId,
  }) =>
      DownloadItem(
        song: song, downloadId: downloadId ?? this.downloadId, status: status ?? this.status, receivedBytes: receivedBytes ?? this.receivedBytes,
        totalBytes: totalBytes ?? this.totalBytes, licenseExpiresAt: licenseExpiresAt ?? this.licenseExpiresAt, error: clearError ? null : (error ?? this.error),
        fileName: fileName ?? this.fileName, completeReported: completeReported ?? this.completeReported, url: url ?? this.url, urlExpiresAt: urlExpiresAt ?? this.urlExpiresAt,
      );

  @override
  List<Object?> get props => [song, downloadId, status, receivedBytes, totalBytes, licenseExpiresAt, error, fileName, completeReported, url];
}

/// What to download. The server expands albums/playlists and enforces plan, quality and quota.
class DownloadTarget extends Equatable {
  const DownloadTarget.song(this.id) : type = 'song';
  const DownloadTarget.album(this.id) : type = 'album';
  const DownloadTarget.playlist(this.id) : type = 'playlist';
  final String type;
  final String id;
  @override
  List<Object?> get props => [type, id];
}

class AuthorizedDownload extends Equatable {
  const AuthorizedDownload({required this.downloadId, required this.songId, required this.url, required this.urlExpiresAt, required this.licenseExpiresAt, this.sizeBytes});
  final String downloadId;
  final String songId;
  final Uri url;
  final DateTime urlExpiresAt;
  final DateTime licenseExpiresAt;
  final int? sizeBytes;
  @override
  List<Object?> get props => [downloadId, songId, url, urlExpiresAt, licenseExpiresAt, sizeBytes];
}

class SyncDecision extends Equatable {
  const SyncDecision({required this.downloadId, required this.songId, required this.keep, this.licenseExpiresAt});
  final String downloadId;
  final String songId;
  final bool keep;
  final DateTime? licenseExpiresAt;
  @override
  List<Object?> get props => [downloadId, songId, keep, licenseExpiresAt];
}

abstract class DownloadRemote {
  Future<List<AuthorizedDownload>> authorize(DownloadTarget target, {required String deviceId, String quality = 'normal'});
  Future<void> complete(String downloadId, int sizeBytes);
  Future<List<SyncDecision>> sync(String deviceId);
  Future<void> remove(String downloadId);
  Future<void> removeAll(String deviceId);
}

/// Where bytes and the index live. A real implementation uses the app's private documents directory.
abstract class DownloadStore {
  Future<String?> readIndex(String userId);
  Future<void> writeIndex(String userId, String json);
  String partPath(String userId, String songId);
  Future<int> partSize(String userId, String songId);
  /// Moves the finished part file into place and returns the final file name.
  Future<String> finalize(String userId, String songId, {required String extension});
  Future<String?> pathOf(String userId, String fileName);
  Future<void> delete(String userId, String songId, {String? fileName});
  Future<void> deleteAll(String userId);
}

class CancelSignal {
  final _c = Completer<void>();
  bool get cancelled => _c.isCompleted;
  Future<void> get whenCancelled => _c.future;
  void cancel() {
    if (!_c.isCompleted) _c.complete();
  }
}

enum TransferFailure { expired, network, http, cancelled, incomplete }

class TransferException implements Exception {
  const TransferException(this.kind, this.message);
  final TransferFailure kind;
  final String message;
  @override
  String toString() => 'TransferException($kind): $message';
}

class TransferOutcome extends Equatable {
  const TransferOutcome({required this.totalBytes, this.contentType});
  final int totalBytes;
  final String? contentType;
  @override
  List<Object?> get props => [totalBytes, contentType];
}

/// Fetches [url] into [partPath], resuming at [resumeFrom] when the server honours Range. Throws [TransferException].
abstract class DownloadTransport {
  Future<TransferOutcome> fetch(Uri url, String partPath, {required int resumeFrom, required void Function(int received, int? total) onProgress, required CancelSignal cancel});
}
