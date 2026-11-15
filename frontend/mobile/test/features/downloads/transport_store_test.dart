import 'dart:async';
import 'dart:io';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:soundwave_mobile/features/downloads/data/dio_transport.dart';
import 'package:soundwave_mobile/features/downloads/data/file_store.dart';
import 'package:soundwave_mobile/features/downloads/domain/downloads.dart';

/// Behaves like our stream endpoint: 200 with the whole body, or 206 + Content-Range for a Range request.
class RangeServer implements HttpClientAdapter {
  RangeServer(this.body, {this.honourRange = true, this.status});
  final Uint8List body;
  final bool honourRange;
  final int? status; // force a status (401, 404, 416 …)
  final List<RequestOptions> calls = [];
  Duration chunkDelay = Duration.zero;

  @override
  Future<ResponseBody> fetch(RequestOptions o, Stream<Uint8List>? req, Future<void>? cancel) async {
    calls.add(o);
    // 416 only applies to ranged requests; a plain request after the client restarts is served normally.
    if (status != null && (status != 416 || o.headers['Range'] != null)) return ResponseBody.fromBytes(const [], status!);
    final range = o.headers['Range'] as String?;
    var start = 0;
    var code = 200;
    final headers = <String, List<String>>{'content-type': ['audio/mpeg']};
    if (range != null && honourRange) {
      start = int.parse(RegExp(r'bytes=(\d+)-').firstMatch(range)![1]!);
      code = 206;
      headers['content-range'] = ['bytes $start-${body.length - 1}/${body.length}'];
    }
    final slice = body.sublist(start);
    headers['content-length'] = ['${slice.length}'];
    Stream<Uint8List> chunks() async* {
      for (var i = 0; i < slice.length; i += 1000) {
        if (chunkDelay > Duration.zero) await Future<void>.delayed(chunkDelay);
        yield Uint8List.sublistView(slice, i, (i + 1000).clamp(0, slice.length));
      }
    }

    return ResponseBody(chunks(), code, headers: headers);
  }

  @override
  void close({bool force = false}) {}
}

Uint8List bytes(int n) => Uint8List.fromList(List.generate(n, (i) => i % 251));

void main() {
  late Directory tmp;
  late String part;

  setUp(() {
    tmp = Directory.systemTemp.createTempSync('sw_dl_');
    part = '${tmp.path}/s1.part';
  });
  tearDown(() => tmp.deleteSync(recursive: true));

  DioDownloadTransport transport(RangeServer s) => DioDownloadTransport(Dio()..httpClientAdapter = s);
  Future<TransferOutcome> run(DioDownloadTransport t, {int from = 0, CancelSignal? cancel, void Function(int, int?)? progress}) =>
      t.fetch(Uri.parse('http://x/s1?sig=1'), part, resumeFrom: from, onProgress: progress ?? (_, _) {}, cancel: cancel ?? CancelSignal());

  group('DioDownloadTransport', () {
    test('downloads the whole file and reports size and type', () async {
      final data = bytes(4500);
      final seen = <int>[];
      final out = await run(transport(RangeServer(data)), progress: (r, t) => seen.add(r));
      expect(File(part).readAsBytesSync(), data);
      expect(out.totalBytes, 4500);
      expect(out.contentType, 'audio/mpeg');
      expect(seen.last, 4500);
    });

    test('resumes with a Range request and appends, producing a byte-identical file', () async {
      final data = bytes(5000);
      File(part).writeAsBytesSync(data.sublist(0, 2000));
      final server = RangeServer(data);
      final out = await run(transport(server), from: 2000);
      expect(server.calls.single.headers['Range'], 'bytes=2000-');
      expect(File(part).readAsBytesSync(), data);
      expect(out.totalBytes, 5000, reason: 'total comes from Content-Range, not from the partial content-length');
    });

    test('if the server ignores Range (200), the file is rewritten from zero, not corrupted by appending', () async {
      final data = bytes(3000);
      File(part).writeAsBytesSync(data.sublist(0, 1000));
      final out = await run(transport(RangeServer(data, honourRange: false)), from: 1000);
      expect(File(part).readAsBytesSync(), data);
      expect(out.totalBytes, 3000);
    });

    test('401/403 means the signed link expired', () async {
      for (final code in [401, 403]) {
        await expectLater(run(transport(RangeServer(bytes(10), status: code))), throwsA(isA<TransferException>().having((e) => e.kind, 'kind', TransferFailure.expired)));
      }
    });

    test('404 is a clear "no longer available" failure', () async {
      await expectLater(run(transport(RangeServer(bytes(10), status: 404))), throwsA(isA<TransferException>().having((e) => e.kind, 'kind', TransferFailure.http).having((e) => e.message, 'message', contains('no longer available'))));
    });

    test('416 on resume discards the bad part file and restarts from zero', () async {
      final data = bytes(2500);
      File(part).writeAsBytesSync(Uint8List(9999)); // garbage "prefix" longer than the real file
      final out = await run(transport(RangeServer(data, status: 416)), from: 9999);
      expect(File(part).readAsBytesSync(), data);
      expect(out.totalBytes, 2500);
    });

    test('cancelling mid-stream throws "cancelled" and keeps what arrived so far for resume', () async {
      final server = RangeServer(bytes(20000))..chunkDelay = const Duration(milliseconds: 15);
      final cancel = CancelSignal();
      final f = run(transport(server), cancel: cancel, progress: (r, _) {
        if (r >= 3000) cancel.cancel();
      });
      await expectLater(f, throwsA(isA<TransferException>().having((e) => e.kind, 'kind', TransferFailure.cancelled)));
      final kept = File(part).lengthSync();
      expect(kept, greaterThanOrEqualTo(3000));
      expect(kept, lessThan(20000));
    });
  });

  group('FileDownloadStore', () {
    late FileDownloadStore store;
    setUp(() => store = FileDownloadStore(tmp));

    test('index round-trips and is replaced atomically (no temp file left behind)', () async {
      expect(await store.readIndex('u1'), isNull);
      await store.writeIndex('u1', '{"a":1}');
      await store.writeIndex('u1', '{"a":2}');
      expect(await store.readIndex('u1'), '{"a":2}');
      expect(Directory('${tmp.path}/u1').listSync().map((e) => e.path.split('/').last), ['index.json']);
    });

    test('part → final file, then pathOf and delete', () async {
      File(store.partPath('u1', 's1')).writeAsBytesSync(bytes(10));
      expect(await store.partSize('u1', 's1'), 10);
      final name = await store.finalize('u1', 's1', extension: 'mp3');
      expect(name, 's1.mp3');
      expect(await store.partSize('u1', 's1'), 0);
      expect(await store.pathOf('u1', name), isNotNull);
      await store.delete('u1', 's1', fileName: name);
      expect(await store.pathOf('u1', name), isNull);
    });

    test('users are isolated; file names cannot escape the user folder', () async {
      File(store.partPath('u1', 's1')).writeAsBytesSync(bytes(5));
      final n = await store.finalize('u1', 's1', extension: 'mp3');
      expect(await store.pathOf('u2', n), isNull);
      expect(await store.pathOf('u1', '../u1/$n'), isNull);
      expect(await store.pathOf('u1', '/etc/passwd'), isNull);
      // hostile ids are neutralised rather than interpreted as paths
      expect(store.partPath('../../evil', '../x'), startsWith(tmp.path));
    });

    test('deleteAll removes audio but keeps the folder usable', () async {
      File(store.partPath('u1', 's1')).writeAsBytesSync(bytes(5));
      await store.finalize('u1', 's1', extension: 'mp3');
      await store.writeIndex('u1', '{}');
      await store.deleteAll('u1');
      expect(await store.pathOf('u1', 's1.mp3'), isNull);
      expect(await store.readIndex('u1'), '{}');
    });
  });
}
