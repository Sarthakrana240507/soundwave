import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:soundwave_mobile/core/error/app_exception.dart';
import 'package:soundwave_mobile/core/network/api_client.dart';
import 'package:soundwave_mobile/features/music/domain/entities.dart';
import 'package:soundwave_mobile/features/playlist/data/playlist_repository_impl.dart';
import 'package:soundwave_mobile/features/playlist/domain/playlist.dart';
import 'package:soundwave_mobile/features/playlist/presentation/bloc/playlist_cubits.dart';

import '../../helpers.dart';

/// A tiny in-memory "server" with real optimistic-concurrency semantics, so the cubit is tested against the
/// same contract the backend enforces (conditional writes, 409 VERSION_CONFLICT carrying the current version).
class FakeServer implements PlaylistRepository {
  FakeServer(List<Song> initial, {this.role = PlaylistRole.owner}) : tracks = [...initial];
  final PlaylistRole role;
  List<Song> tracks;
  int version = 1;
  final List<String> log = [];
  Completer<void>? gate; // hold the next write to prove ordering
  Object? failNext;

  PlaylistBrief get brief => PlaylistBrief(id: 'p1', name: 'Mix', version: version, trackCount: tracks.length, role: role);

  Future<PlaylistWrite> _write(String what, int? expected, void Function() apply) async {
    log.add('$what@${expected ?? '-'}');
    if (gate != null) await gate!.future;
    if (failNext != null) {
      final e = failNext!;
      failNext = null;
      throw e;
    }
    if (expected != null && expected != version) throw const AppException('VERSION_CONFLICT', 'stale', status: 409);
    apply();
    version++;
    return PlaylistWrite(version, tracks.length);
  }

  @override
  Future<PlaylistDetail> get(String id) async => PlaylistDetail(brief: brief, tracks: [...tracks]);
  @override
  Future<PlaylistWrite> removeSong(String id, String songId, {int? expectedVersion}) => _write('remove:$songId', expectedVersion, () => tracks.removeWhere((s) => s.id == songId));
  @override
  Future<PlaylistWrite> reorder(String id, List<String> songIds, {int? expectedVersion}) => _write('reorder:${songIds.join(',')}', expectedVersion, () {
        final by = {for (final s in tracks) s.id: s};
        tracks = [for (final i in songIds) by[i]!];
      });
  @override
  Future<PlaylistWrite> rename(String id, {String? name, String? description, bool? public, int? expectedVersion}) => _write('rename:$name', expectedVersion, () {});
  @override
  Future<PlaylistWrite> addSongs(String id, List<String> songIds, {int? expectedVersion}) => _write('add', expectedVersion, () {});
  @override
  Future<bool> setFollowed(String id, bool follow) async => follow;
  @override
  Future<Paged<PlaylistBrief>> list({String scope = 'mine', String? cursor, int limit = 30}) async => Paged([brief], null);
  @override
  Future<PlaylistBrief> create(String name, {String? description, bool public = false}) async => brief;
  @override
  Future<void> delete(String id) async {}
  @override
  Future<List<HistoryEntry>> history(String id) async => const [];
  @override
  Future<PlaylistBrief> duplicate(String id) async => brief;
}

List<String> ids(PlaylistDetailCubit c) => c.state.detail!.tracks.map((s) => s.id).toList();

void main() {
  group('PlaylistDetailCubit', () {
    late FakeServer server;
    late PlaylistDetailCubit cubit;

    setUp(() async {
      server = FakeServer(songs(4)); // s1..s4
      cubit = PlaylistDetailCubit(server, 'p1');
      await cubit.load();
    });
    tearDown(() => cubit.close());

    test('loads tracks and the server version', () {
      expect(ids(cubit), ['s1', 's2', 's3', 's4']);
      expect(cubit.state.detail!.brief.version, 1);
    });

    test('remove is optimistic: the row disappears before the server answers', () async {
      server.gate = Completer();
      final f = cubit.removeSong('s2');
      await Future<void>.delayed(Duration.zero);
      expect(ids(cubit), ['s1', 's3', 's4']);
      expect(cubit.state.saving, 1);
      server.gate!.complete();
      await f;
      expect(cubit.state.saving, 0);
      expect(cubit.state.detail!.brief.version, 2);
      expect(server.tracks.map((s) => s.id), ['s1', 's3', 's4']);
    });

    test('queued edits are serialized and each carries the version the previous one returned', () async {
      server.gate = Completer();
      final a = cubit.removeSong('s1');
      final b = cubit.removeSong('s2');
      final c = cubit.removeSong('s3');
      await Future<void>.delayed(Duration.zero);
      expect(server.log, ['remove:s1@1'], reason: 'later edits must wait for the first to finish');
      server.gate!.complete();
      await Future.wait([a, b, c]);
      expect(server.log, ['remove:s1@1', 'remove:s2@2', 'remove:s3@3']);
      expect(ids(cubit), ['s4']);
      expect(cubit.state.detail!.brief.version, 4);
    });

    test('reorder follows ReorderableListView semantics (drop-after index) and sends the full permutation', () async {
      await cubit.reorder(0, 3); // drag the first row to just before the 4th => s2,s3,s1,s4
      expect(ids(cubit), ['s2', 's3', 's1', 's4']);
      expect(server.log.single, 'reorder:s2,s3,s1,s4@1');
      await cubit.reorder(3, 0); // last row to the top
      expect(ids(cubit), ['s4', 's2', 's3', 's1']);
    });

    test('reorder to the same position does nothing', () async {
      await cubit.reorder(1, 1);
      await cubit.reorder(1, 2); // dropping a row onto its own slot
      expect(server.log, isEmpty);
    });

    test('a 409 conflict discards the optimistic change, reloads the truth and tells the user', () async {
      server.version = 5; // someone else edited meanwhile
      server.tracks = [...server.tracks, song(9)];
      await cubit.removeSong('s1');
      expect(ids(cubit), ['s1', 's2', 's3', 's4', 's9'], reason: 'server state wins; our optimistic removal is dropped');
      expect(cubit.state.detail!.brief.version, 5);
      expect(cubit.state.noticeIsError, isTrue);
      expect(cubit.state.notice, contains('changed by someone else'));
    });

    test('a non-conflict failure rolls back and surfaces the server message', () async {
      server.failNext = const AppException('FORBIDDEN', 'You do not have edit access to this playlist', status: 403);
      await cubit.removeSong('s2');
      expect(ids(cubit), ['s1', 's2', 's3', 's4']);
      expect(cubit.state.notice, 'You do not have edit access to this playlist');
      expect(cubit.state.saving, 0);
    });

    test('a failed edit does not block the next one', () async {
      server.failNext = const AppException('NETWORK', 'offline');
      await cubit.removeSong('s1');
      await cubit.removeSong('s4');
      expect(ids(cubit), ['s1', 's2', 's3']);
    });

    test('rename updates the header immediately and confirms with a notice', () async {
      await cubit.rename(name: 'New name');
      expect(cubit.state.detail!.brief.name, 'New name');
      expect(cubit.state.notice, 'Saved');
    });

    test('follow toggles optimistically and reverts when the request fails', () async {
      final failing = _FailingFollow(songs(1));
      final c = PlaylistDetailCubit(failing, 'p1');
      await c.load();
      await c.toggleFollow();
      expect(c.state.detail!.isFollowing, isFalse);
      expect(c.state.noticeIsError, isTrue);
      await c.close();
    });
  });

  group('PlaylistsCubit', () {
    test('creates, lists first, and deletes only after the server confirms', () async {
      final server = FakeServer(const []);
      final c = PlaylistsCubit(server);
      await c.load();
      expect(c.state.items, hasLength(1));
      await c.create('Another');
      expect(c.state.items, hasLength(2));
      await c.delete('p1'); // the fake hands out the same id for every playlist, so both go
      expect(c.state.items, isEmpty);
    });
  });

  group('PlaylistRepositoryImpl request shaping', () {
    ApiClient api(FakeAdapter a) => ApiClient(MemoryTokenStore(), dio: Dio(BaseOptions(baseUrl: 'http://t/api/v1'))..httpClientAdapter = a);
    const brief = {'id': 'p1', 'name': 'Mix', 'visibility': 'private', 'collaborative': false, 'trackCount': 0, 'version': 1, 'role': 'owner'};

    test('create sends only provided fields and maps the role', () async {
      final a = FakeAdapter((_) => okJson(brief));
      final p = await PlaylistRepositoryImpl(api(a)).create('Mix', public: true);
      expect(a.calls.single.data, {'name': 'Mix', 'visibility': 'public'});
      expect(p.role, PlaylistRole.owner);
      expect(p.canEdit, isTrue);
    });

    test('edits send expectedVersion: in the body for add/reorder/rename, in the query for remove', () async {
      final a = FakeAdapter((_) => okJson({'id': 'p1', 'version': 4, 'trackCount': 2, 'skippedDuplicates': ['s1']}));
      final repo = PlaylistRepositoryImpl(api(a));
      final add = await repo.addSongs('p1', ['s1', 's2'], expectedVersion: 3);
      await repo.removeSong('p1', 's1', expectedVersion: 4);
      await repo.reorder('p1', ['s2', 's1'], expectedVersion: 5);
      await repo.rename('p1', name: 'X', expectedVersion: 6);
      expect(add.version, 4);
      expect(add.skippedDuplicates, 1);
      expect(a.calls[0].data, {'songIds': ['s1', 's2'], 'expectedVersion': 3});
      expect(a.calls[1].queryParameters, {'expectedVersion': 4});
      expect(a.calls[2].path, '/playlists/p1/songs/order');
      expect(a.calls[2].data, {'songIds': ['s2', 's1'], 'expectedVersion': 5});
      expect(a.calls[3].data, {'name': 'X', 'expectedVersion': 6});
    });

    test('omits expectedVersion entirely when unknown (server then recomputes on fresh state)', () async {
      final a = FakeAdapter((_) => okJson({'id': 'p1', 'version': 2, 'trackCount': 1}));
      await PlaylistRepositoryImpl(api(a)).addSongs('p1', ['s1']);
      expect((a.calls.single.data as Map).containsKey('expectedVersion'), isFalse);
    });

    test('viewers and public readers cannot edit', () async {
      final a = FakeAdapter((_) => okJson({...brief, 'role': 'public'}));
      final p = await PlaylistRepositoryImpl(api(a)).create('x');
      expect(p.canEdit, isFalse);
      expect(roleFrom('editor'), PlaylistRole.editor);
      expect(roleFrom('weird'), PlaylistRole.none);
    });

    test('get maps tracks, version and follow state', () async {
      final a = FakeAdapter((_) => okJson({
            ...brief, 'isFollowing': true, 'version': 7,
            'tracks': [{'id': 's1', 'title': 'One', 'durationSec': 90, 'artist': {'id': 'a', 'name': 'Aurora'}}],
          }));
      final d = await PlaylistRepositoryImpl(api(a)).get('p1');
      expect(d.tracks.single.title, 'One');
      expect(d.brief.version, 7);
      expect(d.isFollowing, isTrue);
    });
  });
}

class _FailingFollow extends FakeServer {
  _FailingFollow(super.initial);
  @override
  Future<bool> setFollowed(String id, bool follow) async => throw const AppException('NETWORK', 'offline');
}
