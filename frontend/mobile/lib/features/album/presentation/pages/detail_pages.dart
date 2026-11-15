import '../../../downloads/domain/downloads.dart';
import '../../../downloads/presentation/widgets/download_widgets.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';

import '../../../../common/widgets/media_card.dart';
import '../../../../common/widgets/states.dart';
import '../../../../core/di/injection.dart';
import '../../../../core/utils/format.dart';
import '../../../home/presentation/bloc/home_cubit.dart';
import '../../../music/domain/entities.dart';
import '../../../music/domain/repositories.dart';
import '../../../music/presentation/widgets/song_tile.dart';
import '../../../player/presentation/bloc/player_cubit.dart';
import '../bloc/detail_cubits.dart';

class _Hero extends StatelessWidget {
  const _Hero({required this.id, required this.title, required this.kicker, required this.meta, this.imageUrl, this.round = false, this.actions = const []});
  final String id;
  final String title;
  final String kicker;
  final String meta;
  final String? imageUrl;
  final bool round;
  final List<Widget> actions;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.all(20),
        child: Column(children: [
          SizedBox(width: 200, child: Cover(id: id, title: title, url: imageUrl, size: 200, round: round, radius: 18)),
          const SizedBox(height: 16),
          Text(kicker.toUpperCase(), style: TextStyle(fontSize: 12, letterSpacing: 1.5, color: Theme.of(context).colorScheme.onSurfaceVariant)),
          Semantics(header: true, child: Text(title, textAlign: TextAlign.center, style: Theme.of(context).textTheme.headlineMedium?.copyWith(fontWeight: FontWeight.w900))),
          const SizedBox(height: 4),
          Text(meta, textAlign: TextAlign.center, style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant)),
          const SizedBox(height: 14),
          Wrap(spacing: 10, children: actions),
        ]),
      );
}

class AlbumPage extends StatelessWidget {
  const AlbumPage({super.key, required this.id});
  final String id;
  @override
  Widget build(BuildContext context) => BlocProvider(
        create: (_) => AlbumCubit(getIt<CatalogRepository>(), id)..load(),
        child: Scaffold(
          appBar: AppBar(),
          body: BlocBuilder<AlbumCubit, Section<Album>>(
            builder: (context, s) {
              switch (s.status) {
                case LoadStatus.loading:
                  return const ListSkeleton();
                case LoadStatus.failure:
                  return ErrorView(error: s.error!, onRetry: () => context.read<AlbumCubit>().load());
                case LoadStatus.success:
                  final a = s.data!;
                  return ListView(padding: const EdgeInsets.only(bottom: 24), children: [
                    _Hero(id: a.id, title: a.title, kicker: a.type, imageUrl: a.coverUrl, meta: '${a.artist?.name ?? ''} · ${a.releaseDate.year} · ${a.trackCount} songs · ${fmtDuration(a.durationSec)}', actions: [
                      FilledButton.icon(onPressed: a.tracks.isEmpty ? null : () => context.read<PlayerCubit>().play(a.tracks, source: 'album ${a.title}'), icon: const Icon(Icons.play_arrow_rounded), label: const Text('Play')),
                      DownloadAllButton(target: DownloadTarget.album(a.id), songs: a.tracks),
                    ]),
                    if (a.tracks.isEmpty) const EmptyView(title: 'No tracks yet', body: 'This album has no approved tracks.') else for (var i = 0; i < a.tracks.length; i++) SongTile(song: a.tracks[i], queue: a.tracks, index: i, source: 'album ${a.title}', showIndex: true),
                  ]);
              }
            },
          ),
        ),
      );
}

class ArtistPage extends StatelessWidget {
  const ArtistPage({super.key, required this.id});
  final String id;
  @override
  Widget build(BuildContext context) => BlocProvider(
        create: (_) => ArtistCubit(getIt<CatalogRepository>(), id)..load(),
        child: Scaffold(
          appBar: AppBar(),
          body: BlocBuilder<ArtistCubit, Section<Artist>>(
            builder: (context, s) {
              switch (s.status) {
                case LoadStatus.loading:
                  return const ListSkeleton();
                case LoadStatus.failure:
                  return ErrorView(error: s.error!, onRetry: () => context.read<ArtistCubit>().load());
                case LoadStatus.success:
                  final a = s.data!;
                  return ListView(padding: const EdgeInsets.only(bottom: 24), children: [
                    _Hero(id: a.id, title: a.name, kicker: a.verified ? '✔ Verified artist' : 'Artist', imageUrl: a.imageUrl, round: true, meta: '${fmtCount(a.monthlyListeners)} monthly listeners · ${fmtCount(a.followerCount)} followers', actions: [
                      FilledButton.icon(onPressed: a.popularSongs.isEmpty ? null : () => context.read<PlayerCubit>().play(a.popularSongs, source: 'artist ${a.name}'), icon: const Icon(Icons.play_arrow_rounded), label: const Text('Play')),
                      OutlinedButton(
                        onPressed: () async {
                          final cubit = context.read<ArtistCubit>();
                          await cubit.toggleFollow();
                          if (context.mounted && cubit.lastError != null) showToast(context, cubit.lastError!, error: true);
                        },
                        child: Text(a.isFollowing ? 'Following' : 'Follow'),
                      ),
                    ]),
                    if (a.bio != null && a.bio!.isNotEmpty) Padding(padding: const EdgeInsets.symmetric(horizontal: 20), child: Text(a.bio!, style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant, height: 1.4))),
                    Padding(padding: const EdgeInsets.fromLTRB(16, 20, 16, 4), child: Text('Popular', style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w800))),
                    if (a.popularSongs.isEmpty) const EmptyView(title: 'No songs yet') else for (var i = 0; i < a.popularSongs.length; i++) SongTile(song: a.popularSongs[i], queue: a.popularSongs, index: i, source: 'artist ${a.name}', showIndex: true),
                    if (a.albums.isNotEmpty) Shelf(title: 'Albums', children: [for (final al in a.albums) MediaCard(id: al.id, title: al.title, subtitle: '${al.releaseDate.year}', imageUrl: al.coverUrl, onTap: () => context.push('/album/${al.id}'))]),
                  ]);
              }
            },
          ),
        ),
      );
}

class GenrePage extends StatelessWidget {
  const GenrePage({super.key, required this.id, required this.name});
  final String id;
  final String name;
  @override
  Widget build(BuildContext context) => BlocProvider(
        create: (_) => GenreSongsCubit(getIt<CatalogRepository>(), id)..load(),
        child: Scaffold(
          appBar: AppBar(title: Text(name)),
          body: BlocBuilder<GenreSongsCubit, Section<List<Song>>>(
            builder: (context, s) {
              switch (s.status) {
                case LoadStatus.loading:
                  return const ListSkeleton();
                case LoadStatus.failure:
                  return ErrorView(error: s.error!, onRetry: () => context.read<GenreSongsCubit>().load());
                case LoadStatus.success:
                  final songs = s.data!;
                  if (songs.isEmpty) return const EmptyView(title: 'Nothing here yet', body: 'No approved songs in this genre.');
                  final cubit = context.read<GenreSongsCubit>();
                  return NotificationListener<ScrollNotification>(
                    onNotification: (n) {
                      if (n.metrics.pixels > n.metrics.maxScrollExtent - 300) cubit.more();
                      return false;
                    },
                    child: ListView.builder(itemCount: songs.length, itemBuilder: (_, i) => SongTile(song: songs[i], queue: songs, index: i, source: 'genre $name', showIndex: true)),
                  );
              }
            },
          ),
        ),
      );
}
