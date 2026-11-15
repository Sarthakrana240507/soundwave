import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../../common/widgets/states.dart';
import '../../../../core/di/injection.dart';
import '../../../../core/error/app_exception.dart';
import '../../../music/domain/entities.dart';
import '../../../music/domain/repositories.dart';
import '../../../music/presentation/bloc/liked_cubit.dart';
import '../../../music/presentation/widgets/song_tile.dart';
import '../../../player/presentation/bloc/player_cubit.dart';
import '../../../downloads/presentation/pages/downloads_view.dart';
import '../../../playlist/presentation/pages/playlists_view.dart';

class LibraryPage extends StatelessWidget {
  const LibraryPage({super.key});
  @override
  Widget build(BuildContext context) => DefaultTabController(
    length: 3,
    child: Scaffold(
      appBar: AppBar(
        title: const Text(
          'Your Library',
          style: TextStyle(fontWeight: FontWeight.w900),
        ),
        bottom: const TabBar(
          tabs: [
            Tab(text: 'Playlists'),
            Tab(text: 'Liked'),
            Tab(text: 'Downloads'),
          ],
        ),
      ),
      body: const TabBarView(children: [PlaylistsView(), LikedSongsView(), DownloadsView()]),
    ),
  );
}

class LikedSongsView extends StatefulWidget {
  const LikedSongsView({super.key});
  @override
  State<LikedSongsView> createState() => _LikedSongsViewState();
}

class _LikedSongsViewState extends State<LikedSongsView>
    with AutomaticKeepAliveClientMixin {
  @override
  bool get wantKeepAlive => true;

  List<Song>? _songs;
  String? _cursor;
  Object? _error;
  bool _loading = true;
  bool _more = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final p = await getIt<LibraryRepository>().likedSongs();
      if (!mounted) return;
      setState(() {
        _songs = p.items;
        _cursor = p.nextCursor;
        _loading = false;
      });
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = AppException.from(e);
          _loading = false;
        });
      }
    }
  }

  Future<void> _loadMore() async {
    if (_cursor == null || _more) return;
    _more = true;
    try {
      final p = await getIt<LibraryRepository>().likedSongs(cursor: _cursor);
      if (mounted) {
        setState(() {
          _songs = [...?_songs, ...p.items];
          _cursor = p.nextCursor;
        });
      }
    } catch (_) {
      /* try again on next scroll */
    } finally {
      _more = false;
    }
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    return Scaffold(
      body: _loading
          ? const ListSkeleton()
          : _error != null
          ? ErrorView(error: _error!, onRetry: _load)
          // Un-liking from this screen updates the global set; hide those rows immediately.
          : BlocBuilder<LikedCubit, Set<String>>(
              builder: (context, liked) {
                final songs = (_songs ?? const <Song>[])
                    .where((s) => liked.contains(s.id))
                    .toList();
                if (songs.isEmpty) {
                  return const EmptyView(
                    title: 'Songs you like appear here',
                    body: 'Tap the heart on any track to save it.',
                    icon: Icons.favorite_border_rounded,
                  );
                }
                return RefreshIndicator(
                  onRefresh: _load,
                  child: NotificationListener<ScrollNotification>(
                    onNotification: (n) {
                      if (n.metrics.pixels > n.metrics.maxScrollExtent - 300) {
                        _loadMore();
                      }
                      return false;
                    },
                    child: ListView(
                      children: [
                        Padding(
                          padding: const EdgeInsets.all(16),
                          child: Row(
                            children: [
                              Text(
                                'Liked Songs',
                                style: Theme.of(context).textTheme.titleLarge
                                    ?.copyWith(fontWeight: FontWeight.w800),
                              ),
                              const Spacer(),
                              FilledButton.icon(
                                onPressed: () => context
                                    .read<PlayerCubit>()
                                    .play(songs, source: 'liked songs'),
                                icon: const Icon(Icons.play_arrow_rounded),
                                label: const Text('Play all'),
                              ),
                            ],
                          ),
                        ),
                        for (var i = 0; i < songs.length; i++)
                          SongTile(
                            song: songs[i],
                            queue: songs,
                            index: i,
                            source: 'liked songs',
                          ),
                      ],
                    ),
                  ),
                );
              },
            ),
    );
  }
}
