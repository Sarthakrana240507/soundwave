import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:soundwave_mobile/core/error/app_exception.dart';
import 'package:soundwave_mobile/features/downloads/data/download_manager.dart';
import 'package:soundwave_mobile/features/downloads/domain/downloads.dart';

import '../../helpers.dart';
import 'fakes.dart';

Future<void> settle() => Future<void>.delayed(const Duration(milliseconds: 20));

void main() {
  late MemoryStore store;
  late FakeRemote remote;
  late FakeTransport transport;
  late DownloadManager mgr;
  var clock = DateTime.utc(2026, 6, 1);

  DownloadManager build({int concurrency = 2}) => DownloadManager(
        remote: remote, store: store, transport: transport, deviceId: 'device-0001', concurrency: concurrency, now: () => clock,
        songLookup: (id) async => song(int.parse(id.substring(1))),
      );

  setUp(() async {
    clock = DateTime.utc(2026, 6, 1);
    store = MemoryStore();
    remote = FakeRemote();
    transport = FakeTransport(store, 'u1');
    mgr = build();
    await mgr.bindUser('u1');
  });
  tearDown(() => mgr.dispose());

  test('downloads a song, reports completion, and makes it playable offline', () async {
    final r = await mgr.enqueue(const DownloadTarget.song('s1'), known: [song(1)]);
    expect(r.added, 1);
    await settle();
    final i = mgr.item('s1')!;
    expect(i.status, DownloadStatus.completed);
    expect(i.receivedBytes, 1000);
    expect(i.fileName, 's1.mp3', reason: 'extension comes from the response content type so the OS player can decode it');
    expect(remote.calls, containsAllInOrder(['authorize:song:s1', 'complete:d-s1:1000']));
    expect(await mgr.localPath('s1'), '/mem/u1/s1.mp3');
    expect(mgr.isDownloaded('s1'), isTrue);
  });

  test('the server decides: a free plan is refused and nothing is queued or written', () async {
    remote.authorizeError = premiumRequired();
    await expectLater(mgr.enqueue(const DownloadTarget.song('s1')), throwsA(isA<AppException>().having((e) => e.code, 'code', 'PREMIUM_REQUIRED')));
    expect(mgr.items, isEmpty);
    expect(transport.calls, isEmpty);
  });

  test('an album expands server-side; songs we have no details for are looked up', () async {
    remote.expand = ['s1', 's2', 's3'];
    final r = await mgr.enqueue(const DownloadTarget.album('al1'), known: [song(1), song(2)]);
    expect(r.added, 3);
    await settle();
    expect(mgr.items.map((i) => i.song.title), ['Song 1', 'Song 2', 'Song 3']);
    expect(mgr.items.every((i) => i.status == DownloadStatus.completed), isTrue);
  });

  test('songs already downloaded and licensed are not fetched again', () async {
    await mgr.enqueue(const DownloadTarget.song('s1'), known: [song(1)]);
    await settle();
    final r = await mgr.enqueue(const DownloadTarget.song('s1'), known: [song(1)]);
    expect(r.alreadyDownloaded, 1);
    expect(r.added, 0);
    expect(transport.calls, hasLength(1));
  });

  test('never runs more transfers at once than the concurrency limit', () async {
    final gate = Completer<void>();
    transport.script = (c, id, write, cancel) async {
      write(500);
      await gate.future;
      write(1000);
      return const TransferOutcome(totalBytes: 1000);
    };
    remote.expand = ['s1', 's2', 's3', 's4', 's5'];
    await mgr.enqueue(const DownloadTarget.album('al'), known: songs(5));
    await settle();
    expect(transport.maxActive, 2);
    expect(mgr.items.where((i) => i.status == DownloadStatus.queued), hasLength(3));
    gate.complete();
    await settle();
    await settle();
    expect(mgr.items.every((i) => i.status == DownloadStatus.completed), isTrue);
    expect(transport.maxActive, 2);
  });

  group('pause and resume', () {
    test('resumes from the bytes already on disk instead of starting over', () async {
      var first = true;
      transport.script = (c, id, write, cancel) async {
        if (first) {
          first = false;
          write(400);
          await cancel.whenCancelled;
          throw const TransferException(TransferFailure.cancelled, 'cancelled');
        }
        write(1000);
        return const TransferOutcome(totalBytes: 1000, contentType: 'audio/mpeg');
      };
      await mgr.enqueue(const DownloadTarget.song('s1'), known: [song(1)]);
      await settle();
      expect(mgr.item('s1')!.status, DownloadStatus.downloading);
      await mgr.pause('s1');
      expect(mgr.item('s1')!.status, DownloadStatus.paused);
      expect(await store.partSize('u1', 's1'), 400);

      mgr.resume('s1');
      await settle();
      expect(transport.calls.map((c) => c.resumeFrom), [0, 400]);
      expect(mgr.item('s1')!.status, DownloadStatus.completed);
    });

    test('pausing a queued item stops it from ever starting', () async {
      final gate = Completer<void>();
      transport.script = (c, id, write, cancel) async {
        await gate.future;
        write(1000);
        return const TransferOutcome(totalBytes: 1000);
      };
      remote.expand = ['s1', 's2', 's3'];
      await mgr.enqueue(const DownloadTarget.album('a'), known: songs(3));
      await settle();
      await mgr.pause('s3');
      gate.complete();
      await settle();
      expect(mgr.item('s3')!.status, DownloadStatus.paused);
      expect(transport.calls.where((c) => c.url.path.endsWith('s3')), isEmpty);
    });
  });

  group('signed-URL expiry', () {
    test('a rejected link is re-authorised once and the transfer carries on from the same byte', () async {
      var n = 0;
      transport.script = (c, id, write, cancel) async {
        if (n++ == 0) {
          write(300);
          throw const TransferException(TransferFailure.expired, 'expired');
        }
        write(1000);
        return const TransferOutcome(totalBytes: 1000);
      };
      await mgr.enqueue(const DownloadTarget.song('s1'), known: [song(1)]);
      await settle();
      expect(mgr.item('s1')!.status, DownloadStatus.completed);
      expect(transport.calls.map((c) => c.resumeFrom), [0, 300]);
      expect(transport.calls[0].url, isNot(transport.calls[1].url), reason: 'second attempt must use a fresh signed URL');
      expect(remote.calls.where((c) => c.startsWith('authorize')), hasLength(2));
    });

    test('a link that is already stale before we start is refreshed first, not attempted', () async {
      remote.urlExpiry = clock.subtract(const Duration(minutes: 1));
      var refreshed = false;
      transport.script = (c, id, write, cancel) async {
        if (!refreshed) {
          refreshed = true;
          remote.urlExpiry = DateTime.utc(2099); // later authorizations return a valid link
        }
        write(1000);
        return const TransferOutcome(totalBytes: 1000);
      };
      await mgr.enqueue(const DownloadTarget.song('s1'), known: [song(1)]);
      await settle();
      expect(mgr.item('s1')!.status, DownloadStatus.completed);
      expect(remote.calls.where((c) => c.startsWith('authorize')), hasLength(2));
    });

    test('if it expires again right after, we fail rather than loop forever', () async {
      transport.script = (c, id, write, cancel) async => throw const TransferException(TransferFailure.expired, 'The download link expired.');
      await mgr.enqueue(const DownloadTarget.song('s1'), known: [song(1)]);
      await settle();
      expect(mgr.item('s1')!.status, DownloadStatus.failed);
      expect(transport.calls, hasLength(2));
    });
  });

  group('failures', () {
    test('a network error marks the item failed with a readable message, and Resume retries it', () async {
      var n = 0;
      transport.script = (c, id, write, cancel) async {
        if (n++ == 0) {
          write(200);
          throw const TransferException(TransferFailure.network, "Couldn't reach the server. Check your connection and resume.");
        }
        write(1000);
        return const TransferOutcome(totalBytes: 1000);
      };
      await mgr.enqueue(const DownloadTarget.song('s1'), known: [song(1)]);
      await settle();
      expect(mgr.item('s1')!.status, DownloadStatus.failed);
      expect(mgr.item('s1')!.error, contains('connection'));
      mgr.resume('s1');
      await settle();
      expect(mgr.item('s1')!.status, DownloadStatus.completed);
      expect(transport.calls.last.resumeFrom, 200);
    });

    test('a truncated file is deleted and never marked playable', () async {
      transport.script = (c, id, write, cancel) async {
        write(700); // server says 1000 total but the stream ended early
        return const TransferOutcome(totalBytes: 1000);
      };
      await mgr.enqueue(const DownloadTarget.song('s1'), known: [song(1)]);
      await settle();
      final i = mgr.item('s1')!;
      expect(i.status, DownloadStatus.failed);
      expect(i.error, contains('incomplete'));
      expect(await mgr.localPath('s1'), isNull);
      expect(await store.partSize('u1', 's1'), 0);
    });

    test('a failed completion report does not lose the file; sync retries the report', () async {
      remote.completeError = const AppException('NETWORK', 'offline');
      await mgr.enqueue(const DownloadTarget.song('s1'), known: [song(1)]);
      await settle();
      expect(mgr.item('s1')!.status, DownloadStatus.completed);
      expect(mgr.item('s1')!.completeReported, isFalse);
      remote.completeError = null;
      await mgr.sync();
      expect(mgr.item('s1')!.completeReported, isTrue);
    });
  });

  group('users and persistence', () {
    test('another account on the same device cannot see or play the first account\'s downloads', () async {
      await mgr.enqueue(const DownloadTarget.song('s1'), known: [song(1)]);
      await settle();
      await mgr.bindUser('u2');
      expect(mgr.items, isEmpty);
      expect(await mgr.localPath('s1'), isNull);
      await mgr.bindUser(null);
      expect(await mgr.localPath('s1'), isNull);
      await mgr.bindUser('u1');
      expect(await mgr.localPath('s1'), '/mem/u1/s1.mp3', reason: 'returning user gets their copies back without re-downloading');
    });

    test('the index survives a restart; a transfer interrupted by a kill comes back paused, not silently running', () async {
      final gate = Completer<void>();
      transport.script = (c, id, write, cancel) async {
        write(250);
        await gate.future;
        throw const TransferException(TransferFailure.cancelled, 'x');
      };
      remote.expand = ['s1', 's2'];
      await mgr.enqueue(const DownloadTarget.album('a'), known: songs(2));
      await settle();
      final snapshot = Map<String, String>.from(store.indexes);
      gate.complete();
      await settle();
      store.indexes.addAll(snapshot); // as if the process died before it could record the pause

      final fresh = build();
      await fresh.bindUser('u1');
      expect(fresh.items.map((i) => i.songId), ['s1', 's2']);
      expect(fresh.items.map((i) => i.status), everyElement(DownloadStatus.paused));
      expect(fresh.item('s1')!.song.title, 'Song 1', reason: 'metadata is stored, so the offline library renders without network');
      await fresh.dispose();
    });

    test('a corrupt index is ignored instead of crashing', () async {
      store.indexes['u3'] = '{not json';
      await mgr.bindUser('u3');
      expect(mgr.items, isEmpty);
    });
  });

  group('licenses', () {
    test('a copy stops playing once its license lapses, and sync renews it', () async {
      await mgr.enqueue(const DownloadTarget.song('s1'), known: [song(1)]);
      await settle();
      expect(await mgr.localPath('s1'), isNotNull);

      clock = DateTime.utc(2030, 1, 2); // past the 2030-01-01 license
      expect(await mgr.localPath('s1'), isNull, reason: 'expired license: must go online to renew');
      expect(mgr.isDownloaded('s1'), isFalse);

      remote.syncScript = (_) => [SyncDecision(downloadId: 'd-s1', songId: 's1', keep: true, licenseExpiresAt: DateTime.utc(2030, 2, 1))];
      final s = await mgr.sync();
      expect(s.renewed, 1);
      expect(await mgr.localPath('s1'), isNotNull);
    });

    test('sync deletes copies the server revoked (plan lapsed or song removed), file and all', () async {
      remote.expand = ['s1', 's2'];
      await mgr.enqueue(const DownloadTarget.album('a'), known: songs(2));
      await settle();
      remote.syncScript = (_) => [
            const SyncDecision(downloadId: 'd-s1', songId: 's1', keep: false),
            SyncDecision(downloadId: 'd-s2', songId: 's2', keep: true, licenseExpiresAt: DateTime.utc(2031)),
          ];
      final s = await mgr.sync();
      expect((s.removed, s.renewed), (1, 1));
      expect(mgr.item('s1'), isNull);
      expect(await mgr.localPath('s1'), isNull);
      expect(store.files.keys, ['u1/s2.mp3']);
    });
  });

  group('removing', () {
    test('removal deletes the file and frees the server quota slot', () async {
      await mgr.enqueue(const DownloadTarget.song('s1'), known: [song(1)]);
      await settle();
      await mgr.remove('s1');
      expect(mgr.items, isEmpty);
      expect(store.files, isEmpty);
      expect(remote.calls, contains('remove:d-s1'));
    });

    test('if the server cannot be reached the release is remembered and retried on sync', () async {
      await mgr.enqueue(const DownloadTarget.song('s1'), known: [song(1)]);
      await settle();
      remote.removeError = const AppException('NETWORK', 'offline');
      await mgr.remove('s1');
      expect(store.files, isEmpty, reason: 'the local copy is gone regardless');
      remote.removeError = null;
      remote.calls.clear();
      await mgr.sync();
      expect(remote.calls, contains('remove:d-s1'));
    });

    test('removing something mid-transfer cancels it and leaves no partial file behind', () async {
      transport.script = (c, id, write, cancel) async {
        write(300);
        await cancel.whenCancelled;
        throw const TransferException(TransferFailure.cancelled, 'x');
      };
      await mgr.enqueue(const DownloadTarget.song('s1'), known: [song(1)]);
      await settle();
      await mgr.remove('s1');
      expect(mgr.items, isEmpty);
      expect(await store.partSize('u1', 's1'), 0);
    });

    test('remove all clears every copy on this device', () async {
      remote.expand = ['s1', 's2'];
      await mgr.enqueue(const DownloadTarget.album('a'), known: songs(2));
      await settle();
      await mgr.removeAll();
      expect(mgr.items, isEmpty);
      expect(store.files, isEmpty);
      expect(remote.calls, contains('removeAll'));
    });
  });
}
