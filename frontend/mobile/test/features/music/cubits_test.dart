import 'dart:async';

import 'package:bloc_test/bloc_test.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:soundwave_mobile/core/error/app_exception.dart';
import 'package:soundwave_mobile/features/album/presentation/bloc/detail_cubits.dart';
import 'package:soundwave_mobile/features/home/presentation/bloc/home_cubit.dart';
import 'package:soundwave_mobile/features/music/domain/entities.dart';
import 'package:soundwave_mobile/features/music/domain/repositories.dart';
import 'package:soundwave_mobile/features/music/presentation/bloc/liked_cubit.dart';
import 'package:soundwave_mobile/features/player/data/queue_persistence.dart';
import 'package:soundwave_mobile/features/player/domain/queue_model.dart';
import 'package:soundwave_mobile/features/player/presentation/bloc/player_cubit.dart';
import 'package:soundwave_mobile/features/search/presentation/bloc/search_cubit.dart';

import '../../helpers.dart';

void main() {
  setUpAll(() => registerFallbackValue(SongSort.newest)); // mocktail needs a sample for enum matchers

  group('LikedCubit', () {
    late MockLibrary repo;
    setUp(() => repo = MockLibrary());

    test('load fills the set; a failed load leaves hearts empty instead of crashing', () async {
      when(() => repo.likedSongIds()).thenAnswer((_) async => {'s1', 's2'});
      final c = LikedCubit(repo);
      await c.load();
      expect(c.state, {'s1', 's2'});
      when(() => repo.likedSongIds()).thenThrow(const AppException('NETWORK', 'x'));
      await c.load();
      expect(c.state, {'s1', 's2'});
    });

    test('toggle is optimistic: the heart flips before the server answers', () async {
      final gate = Completer<void>();
      when(() => repo.setLiked('s1', true)).thenAnswer((_) => gate.future);
      final c = LikedCubit(repo);
      final f = c.toggle('s1');
      expect(c.isLiked('s1'), isTrue); // immediately
      gate.complete();
      await f;
      expect(c.isLiked('s1'), isTrue);
      expect(c.lastError, isNull);
    });

    test('a failed like is rolled back and reported', () async {
      when(() => repo.setLiked('s1', true)).thenThrow(const AppException('NETWORK', 'x'));
      final c = LikedCubit(repo);
      await c.toggle('s1');
      expect(c.isLiked('s1'), isFalse);
      expect(c.lastError, isNotNull);
    });

    test('a failed unlike is rolled back too', () async {
      when(() => repo.likedSongIds()).thenAnswer((_) async => {'s1'});
      when(() => repo.setLiked('s1', false)).thenThrow(const AppException('NETWORK', 'x'));
      final c = LikedCubit(repo);
      await c.load();
      await c.toggle('s1');
      expect(c.isLiked('s1'), isTrue);
    });

    test('double-taps while a request is in flight are ignored (no duplicate calls)', () async {
      final gate = Completer<void>();
      when(() => repo.setLiked('s1', true)).thenAnswer((_) => gate.future);
      final c = LikedCubit(repo);
      final a = c.toggle('s1');
      final b = c.toggle('s1');
      gate.complete();
      await Future.wait([a, b]);
      verify(() => repo.setLiked('s1', true)).called(1);
      expect(c.isLiked('s1'), isTrue);
    });

    test('clear empties the set on sign-out', () async {
      when(() => repo.likedSongIds()).thenAnswer((_) async => {'s1'});
      final c = LikedCubit(repo);
      await c.load();
      c.clear();
      expect(c.state, isEmpty);
    });
  });

  group('HomeCubit', () {
    late MockDiscovery discovery;
    late MockCatalog catalog;
    setUp(() {
      discovery = MockDiscovery();
      catalog = MockCatalog();
      when(() => discovery.recentlyPlayed()).thenAnswer((_) async => [RecentPlay(song(1), 30)]);
      when(() => discovery.dailyMixes()).thenAnswer((_) async => [DailyMix('m1', 'Daily Mix 1', songs(2))]);
      when(() => discovery.recommendations(limit: any(named: 'limit'))).thenAnswer((_) async => [Recommendation(song(2), const ['Because you like Rock'])]);
      when(() => catalog.songs(sort: any(named: 'sort'), genreId: any(named: 'genreId'), cursor: any(named: 'cursor'), limit: any(named: 'limit'))).thenAnswer((_) async => Paged(songs(3), null));
      when(() => catalog.albums(cursor: any(named: 'cursor'), limit: any(named: 'limit'))).thenAnswer((_) async => const Paged<Album>([], null));
      when(() => catalog.artists(cursor: any(named: 'cursor'), limit: any(named: 'limit'))).thenAnswer((_) async => const Paged<Artist>([], null));
      when(() => catalog.genres()).thenAnswer((_) async => const [Genre(id: 'g1', name: 'Ambient')]);
    });

    test('every section loads independently into success', () async {
      final c = HomeCubit(discovery, catalog);
      await c.load();
      expect(c.state.recent.status, LoadStatus.success);
      expect(c.state.recent.data!.single.resumeAtSec, 30);
      expect(c.state.mixes.data!.single.name, 'Daily Mix 1');
      expect(c.state.recommended.data!.single.reasons, ['Because you like Rock']);
      expect(c.state.trending.data, hasLength(3));
      expect(c.state.genres.data!.single.name, 'Ambient');
    });

    test('one failing section does not blank the rest of the screen', () async {
      when(() => discovery.recommendations(limit: any(named: 'limit'))).thenThrow(const AppException('HTTP_500', 'boom', status: 500));
      final c = HomeCubit(discovery, catalog);
      await c.load();
      expect(c.state.recommended.status, LoadStatus.failure);
      expect((c.state.recommended.error as AppException).message, 'boom');
      expect(c.state.trending.status, LoadStatus.success);
      expect(c.state.genres.status, LoadStatus.success);
    });

    test('load starts every section in the loading state (pull-to-refresh shows skeletons)', () async {
      final c = HomeCubit(discovery, catalog);
      await c.load();
      final states = <HomeState>[];
      final sub = c.stream.listen(states.add);
      final f = c.load();
      await Future<void>.delayed(Duration.zero);
      await f;
      await sub.cancel();
      expect(states.first.recent.status, LoadStatus.loading);
    });
  });

  group('SearchCubit', () {
    late MockSearch repo;
    setUp(() {
      repo = MockSearch();
      when(() => repo.recentSearches()).thenAnswer((_) async => ['kettle']);
      when(() => repo.trending()).thenAnswer((_) async => ['lofi']);
    });
    SearchResults results(String title) => SearchResults(songs: [Song(id: title, title: title, durationSec: 10)]);

    test('typing is debounced: rapid keystrokes produce a single request', () async {
      when(() => repo.searchAll(any(), save: any(named: 'save'))).thenAnswer((i) async => results(i.positionalArguments.first as String));
      final c = SearchCubit(repo, debounce: const Duration(milliseconds: 20));
      c
        ..queryChanged('k')
        ..queryChanged('ke')
        ..queryChanged('ket');
      expect(c.state.phase, SearchPhase.loading);
      await Future<void>.delayed(const Duration(milliseconds: 80));
      verify(() => repo.searchAll('ket', save: false)).called(1);
      verifyNever(() => repo.searchAll('k', save: any(named: 'save')));
      expect(c.state.phase, SearchPhase.results);
      expect(c.state.results.songs.single.title, 'ket');
    });

    test('a slow response for an old query can never overwrite newer results', () async {
      final slow = Completer<SearchResults>();
      when(() => repo.searchAll('ab', save: any(named: 'save'))).thenAnswer((_) => slow.future);
      when(() => repo.searchAll('abc', save: any(named: 'save'))).thenAnswer((_) async => results('abc'));
      final c = SearchCubit(repo, debounce: Duration.zero);
      c.queryChanged('ab');
      await Future<void>.delayed(const Duration(milliseconds: 10));
      c.queryChanged('abc');
      await Future<void>.delayed(const Duration(milliseconds: 10));
      expect(c.state.results.songs.single.title, 'abc');
      slow.complete(results('ab')); // arrives late
      await Future<void>.delayed(const Duration(milliseconds: 10));
      expect(c.state.results.songs.single.title, 'abc');
    });

    test('empty results, failures, and clearing the box each land in the right phase', () async {
      when(() => repo.searchAll('zzz', save: any(named: 'save'))).thenAnswer((_) async => const SearchResults());
      when(() => repo.searchAll('boom', save: any(named: 'save'))).thenThrow(const AppException('NETWORK', 'offline'));
      final c = SearchCubit(repo, debounce: Duration.zero);
      await c.loadLanding();
      c.submit('zzz');
      await Future<void>.delayed(const Duration(milliseconds: 10));
      expect(c.state.phase, SearchPhase.empty);
      c.submit('boom');
      await Future<void>.delayed(const Duration(milliseconds: 10));
      expect(c.state.phase, SearchPhase.failure);
      expect(c.state.error!.isNetwork, isTrue);
      c.queryChanged('   ');
      expect(c.state.phase, SearchPhase.idle);
      expect(c.state.recent, ['kettle']); // landing lists survive
    });

    test('submitting saves the query to history; typing does not', () async {
      when(() => repo.searchAll(any(), save: any(named: 'save'))).thenAnswer((_) async => results('x'));
      final c = SearchCubit(repo, debounce: Duration.zero);
      c.queryChanged('abc');
      await Future<void>.delayed(const Duration(milliseconds: 10));
      verify(() => repo.searchAll('abc', save: false)).called(1);
      c.submit(' abc ');
      await Future<void>.delayed(const Duration(milliseconds: 10));
      verify(() => repo.searchAll('abc', save: true)).called(1);
    });

    test('clearing recent searches updates the landing list', () async {
      when(() => repo.clearRecentSearches()).thenAnswer((_) async {});
      final c = SearchCubit(repo);
      await c.loadLanding();
      await c.clearRecent();
      expect(c.state.recent, isEmpty);
    });
  });

  group('Artist / genre cubits', () {
    late MockCatalog repo;
    setUp(() => repo = MockCatalog());
    const artist = Artist(id: 'a1', name: 'Aurora', followerCount: 10);

    test('follow is optimistic and rolls back on failure', () async {
      when(() => repo.artist('a1')).thenAnswer((_) async => artist);
      final gate = Completer<bool>(); // a real request fails later, not synchronously
      when(() => repo.setArtistFollowed('a1', true)).thenAnswer((_) => gate.future);
      final c = ArtistCubit(repo, 'a1');
      await c.load();
      final f = c.toggleFollow();
      expect(c.state.data!.isFollowing, isTrue);
      expect(c.state.data!.followerCount, 11);
      gate.completeError(const AppException('NETWORK', 'x'));
      await f;
      expect(c.state.data!.isFollowing, isFalse);
      expect(c.state.data!.followerCount, 10);
      expect(c.lastError, isNotNull);
    });

    test('follow then unfollow keeps counts consistent', () async {
      when(() => repo.artist('a1')).thenAnswer((_) async => artist);
      when(() => repo.setArtistFollowed(any(), any())).thenAnswer((i) async => i.positionalArguments[1] as bool);
      final c = ArtistCubit(repo, 'a1');
      await c.load();
      await c.toggleFollow();
      await c.toggleFollow();
      expect(c.state.data!.isFollowing, isFalse);
      expect(c.state.data!.followerCount, 10);
    });

    test('a load failure is surfaced', () async {
      when(() => repo.artist('a1')).thenThrow(const AppException('NOT_FOUND', 'Artist not found', status: 404));
      final c = ArtistCubit(repo, 'a1');
      await c.load();
      expect(c.state.status, LoadStatus.failure);
    });

    test('genre list pages with the cursor and stops when exhausted', () async {
      when(() => repo.songs(sort: any(named: 'sort'), genreId: 'g1', cursor: null, limit: any(named: 'limit'))).thenAnswer((_) async => Paged(songs(2), 'c1'));
      when(() => repo.songs(sort: any(named: 'sort'), genreId: 'g1', cursor: 'c1', limit: any(named: 'limit'))).thenAnswer((_) async => Paged([song(3)], null));
      final c = GenreSongsCubit(repo, 'g1');
      await c.load();
      expect(c.hasMore, isTrue);
      await c.more();
      expect(c.state.data!.map((s) => s.id), ['s1', 's2', 's3']);
      expect(c.hasMore, isFalse);
      await c.more(); // no-op
      verify(() => repo.songs(sort: any(named: 'sort'), genreId: 'g1', cursor: 'c1', limit: any(named: 'limit'))).called(1);
    });
  });

  group('PlayerCubit', () {
    blocTest<PlayerCubit, dynamic>(
      'mirrors engine snapshots',
      build: () => PlayerCubit(fake),
      act: (c) => fake.push(snapshotOf(songs(3), index: 1, playing: true)),
      expect: () => [predicate((s) => (s as dynamic).index == 1 && (s as dynamic).playing == true)],
    );

    test('forwards every command to the engine', () async {
      final f = FakePlayback();
      final c = PlayerCubit(f);
      await c.play(songs(2), index: 1, source: 'album X', resumeAt: const Duration(seconds: 42));
      await c.toggle();
      await c.next();
      await c.previous();
      await c.jump(1);
      await c.seek(const Duration(seconds: 9));
      await c.setSpeed(1.5);
      await c.setVolume(0.5);
      await c.toggleShuffle();
      await c.cycleRepeat();
      await c.addToQueue(song(9));
      await c.playNext(song(8));
      await c.removeAt(0);
      await c.stop();
      expect(f.calls, ['playQueue:2:1:album X:42', 'toggle', 'next', 'previous', 'jump:1', 'seek:9', 'speed:1.5', 'volume:0.5', 'shuffle', 'repeat', 'enqueue:1:false', 'enqueue:1:true', 'remove:0', 'stop']);
      await c.close();
    });

    test('engine errors are exposed for the UI to show', () async {
      final f = FakePlayback();
      final c = PlayerCubit(f);
      final got = c.errors.first;
      f.error('This track requires a Premium plan.');
      expect(await got, contains('Premium'));
      await c.close();
    });
  });

  group('QueuePersistence', () {
    setUp(() => SharedPreferences.setMockInitialValues({}));

    test('round-trips queue, position, shuffle, repeat, speed and volume', () async {
      final prefs = await SharedPreferences.getInstance();
      final store = QueuePersistence(prefs);
      final q = QueueModel(repeat: RepeatSetting.all)..setQueue(songs(4), 2);
      await store.save(q, position: const Duration(seconds: 37), speed: 1.25, volume: 0.6, source: 'album Waves');
      final saved = store.load()!;
      expect(saved.queue.songs.map((s) => s.id), ['s1', 's2', 's3', 's4']);
      expect(saved.queue.index, 2);
      expect(saved.position, const Duration(seconds: 37));
      expect(saved.repeat, RepeatSetting.all);
      expect(saved.speed, 1.25);
      expect(saved.volume, 0.6);
      expect(saved.source, 'album Waves');
      expect(saved.queue.current!.artist!.name, 'Aurora');
    });

    test('keeps the unshuffled order so turning shuffle off still works after a restart', () async {
      final prefs = await SharedPreferences.getInstance();
      final store = QueuePersistence(prefs);
      final q = QueueModel()..setQueue(songs(5), 1)..toggleShuffle();
      await store.save(q, position: Duration.zero, speed: 1, volume: 1, source: '');
      final restored = store.load()!.queue..toggleShuffle();
      expect(restored.songs.map((s) => s.id), ['s1', 's2', 's3', 's4', 's5']);
      expect(restored.current!.id, 's2');
    });

    test('nothing saved => null; an empty queue clears storage', () async {
      final prefs = await SharedPreferences.getInstance();
      final store = QueuePersistence(prefs);
      expect(store.load(), isNull);
      await store.save(QueueModel()..setQueue(songs(2), 0), position: Duration.zero, speed: 1, volume: 1, source: '');
      await store.save(QueueModel(), position: Duration.zero, speed: 1, volume: 1, source: '');
      expect(store.load(), isNull);
    });

    test('corrupt data never crashes startup and is discarded', () async {
      SharedPreferences.setMockInitialValues({'sw.playback.v1': '{"queue": "not a list"'});
      final prefs = await SharedPreferences.getInstance();
      final store = QueuePersistence(prefs);
      expect(store.load(), isNull);
      expect(prefs.getString('sw.playback.v1'), isNull);
    });
  });
}

final fake = FakePlayback();
