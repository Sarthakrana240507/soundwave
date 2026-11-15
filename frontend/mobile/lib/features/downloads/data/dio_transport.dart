import 'dart:io';

import 'package:dio/dio.dart';

import '../domain/downloads.dart';

/// Streams a signed URL to disk, resuming with an HTTP Range request.
/// A plain Dio is used on purpose: the URL carries its own signature, and our auth interceptor must not retry or rewrite it.
class DioDownloadTransport implements DownloadTransport {
  DioDownloadTransport([Dio? dio]) : _dio = dio ?? Dio(BaseOptions(connectTimeout: const Duration(seconds: 15), receiveTimeout: const Duration(seconds: 30)));
  final Dio _dio;

  @override
  Future<TransferOutcome> fetch(Uri url, String partPath, {required int resumeFrom, required void Function(int received, int? total) onProgress, required CancelSignal cancel}) async {
    final token = CancelToken();
    cancel.whenCancelled.then((_) {
      if (!token.isCancelled) token.cancel();
    });
    final Response<ResponseBody> res;
    try {
      res = await _dio.getUri<ResponseBody>(
        url,
        cancelToken: token,
        options: Options(responseType: ResponseType.stream, headers: {if (resumeFrom > 0) 'Range': 'bytes=$resumeFrom-'}, validateStatus: (s) => s != null && s < 500),
      );
    } on DioException catch (e) {
      throw _map(e);
    }

    final status = res.statusCode ?? 0;
    if (status == 401 || status == 403) {
      await res.data?.stream.drain<void>();
      throw const TransferException(TransferFailure.expired, 'The download link expired.');
    }
    if (status == 416) {
      // Our part file is not a valid prefix (or is already complete): discard it and start over rather than guess.
      await res.data?.stream.drain<void>();
      final f = File(partPath);
      if (await f.exists()) await f.delete();
      if (resumeFrom == 0) throw const TransferException(TransferFailure.http, 'The server rejected the download.');
      return fetch(url, partPath, resumeFrom: 0, onProgress: onProgress, cancel: cancel);
    }
    if (status != 200 && status != 206) {
      await res.data?.stream.drain<void>();
      throw TransferException(TransferFailure.http, status == 404 ? 'This song is no longer available.' : 'The server refused the download ($status).');
    }

    // 200 to a ranged request means the server ignored Range: it is sending the whole file, so start from zero.
    final appending = status == 206 && resumeFrom > 0;
    final file = File(partPath);
    final sink = file.openWrite(mode: appending ? FileMode.append : FileMode.write);
    final start = appending ? resumeFrom : 0;
    final total = _total(res.headers, status, start);
    var received = start;
    try {
      await for (final chunk in res.data!.stream) {
        sink.add(chunk);
        received += chunk.length;
        onProgress(received, total);
      }
      await sink.flush();
    } on DioException catch (e) {
      throw _map(e);
    } finally {
      await sink.close();
    }
    return TransferOutcome(totalBytes: total ?? received, contentType: res.headers.value('content-type'));
  }

  /// 206: "bytes 100-999/1000" gives the full size. 200: content-length is the full size.
  static int? _total(Headers h, int status, int start) {
    if (status == 206) {
      final m = RegExp(r'/(\d+)$').firstMatch(h.value('content-range') ?? '');
      if (m != null) return int.parse(m[1]!);
    }
    final len = int.tryParse(h.value('content-length') ?? '');
    return len == null ? null : (status == 206 ? start + len : len);
  }

  static TransferException _map(DioException e) => switch (e.type) {
        DioExceptionType.cancel => const TransferException(TransferFailure.cancelled, 'cancelled'),
        _ => const TransferException(TransferFailure.network, "Couldn't reach the server. Check your connection and resume."),
      };
}
