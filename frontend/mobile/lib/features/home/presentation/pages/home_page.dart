import '../../../notifications/presentation/bloc/notifications_cubit.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';

import '../../../../common/widgets/media_card.dart';
import '../../../../common/widgets/states.dart';
import '../../../authentication/presentation/bloc/auth_bloc.dart';
import '../../../music/domain/entities.dart';
import '../../../music/presentation/widgets/song_tile.dart';
import '../../../player/presentation/bloc/player_cubit.dart';
import '../bloc/home_cubit.dart';

String greeting([DateTime? now]) {
  final h = (now ?? DateTime.now()).hour;
  return h < 5 ? 'Still up' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

class HomePage extends StatelessWidget {
  const HomePage({super.key});
  @override
  Widget build(BuildContext context) {
    final name = context.select((AuthBloc b) => b.state.user?.displayName.split(' ').first ?? '');
    return Scaffold(
      body: SafeArea(
        child: RefreshIndicator(
          onRefresh: () => context.read<HomeCubit>().load(),
          child: BlocBuilder<HomeCubit, HomeState>(
            builder: (context, s) {
              final player = context.read<PlayerCubit>();
              return ListView(padding: const EdgeInsets.only(bottom: 24), children: [
                Padding(
                  padding: const EdgeInsets.only(right: 8, top: 4),
                  child: Row(mainAxisAlignment: MainAxisAlignment.end, children: [
                    IconButton(tooltip: 'Friends', icon: const Icon(Icons.people_alt_outlined), onPressed: () => context.push('/friends')),
                    const _BellButton(),
                    IconButton(tooltip: 'Settings', icon: const Icon(Icons.settings_outlined), onPressed: () => context.push('/settings')),
                  ]),
                ),
                Padding(padding: const EdgeInsets.fromLTRB(16, 16, 16, 0), child: Semantics(header: true, child: Text('${greeting()}, $name', style: Theme.of(context).textTheme.headlineMedium?.copyWith(fontWeight: FontWeight.w900)))),
                _section<List<RecentPlay>>(s.recent, hideWhenEmpty: true, builder: (d) => Shelf(title: 'Continue listening', children: [for (final r in d) MediaCard(id: r.song.id, title: r.song.title, subtitle: r.resumeAtSec != null ? 'Resume at ${r.resumeAtSec! ~/ 60}:${(r.resumeAtSec! % 60).toString().padLeft(2, '0')}' : r.song.artistName, imageUrl: r.song.coverUrl, onTap: () => player.play([r.song], source: 'home', resumeAt: Duration(seconds: r.resumeAtSec ?? 0)))])),
                _section<List<DailyMix>>(s.mixes, hideWhenEmpty: true, builder: (d) => Shelf(title: 'Made for you', children: [for (final m in d) MediaCard(id: m.id, title: m.name, subtitle: '${m.songs.length} songs', onTap: () => player.play(m.songs, source: 'recommendation'))])),
                _recommended(context, s.recommended),
                _songs(context, 'Top charts', s.trending, numbered: true),
                _section<List<Song>>(s.newSongs, hideWhenEmpty: true, builder: (d) => Shelf(title: 'Recently added', children: [for (var i = 0; i < d.length; i++) MediaCard(id: d[i].id, title: d[i].title, subtitle: d[i].artistName, imageUrl: d[i].coverUrl, onTap: () => player.play(d, index: i, source: 'home'))])),
                _section<List<Album>>(s.albums, hideWhenEmpty: true, builder: (d) => Shelf(title: 'New releases', children: [for (final a in d) MediaCard(id: a.id, title: a.title, subtitle: '${a.releaseDate.year} · ${a.artist?.name ?? ''}', imageUrl: a.coverUrl, onTap: () => context.push('/album/${a.id}'))])),
                _section<List<Artist>>(s.artists, hideWhenEmpty: true, builder: (d) => Shelf(title: 'Popular artists', children: [for (final a in d) MediaCard(id: a.id, title: a.name, subtitle: a.verified ? 'Verified artist' : 'Artist', imageUrl: a.imageUrl, round: true, onTap: () => context.push('/artist/${a.id}'))])),
                _section<List<Genre>>(s.genres, hideWhenEmpty: true, builder: (d) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Padding(padding: const EdgeInsets.fromLTRB(16, 20, 16, 8), child: Text('Explore genres', style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w800))),
                  Padding(padding: const EdgeInsets.symmetric(horizontal: 12), child: Wrap(spacing: 8, runSpacing: 4, children: [for (final g in d) ActionChip(label: Text(g.name), onPressed: () => context.push('/genre/${g.id}?name=${Uri.encodeComponent(g.name)}'))])),
                ])),
              ]);
            },
          ),
        ),
      ),
    );
  }

  Widget _section<T>(Section<T> s, {required Widget Function(T) builder, bool hideWhenEmpty = false}) {
    switch (s.status) {
      case LoadStatus.loading:
        return const ShelfSkeleton();
      case LoadStatus.failure:
        return Builder(builder: (context) => Padding(padding: const EdgeInsets.all(16), child: ErrorView(error: s.error!, onRetry: () => context.read<HomeCubit>().load())));
      case LoadStatus.success:
        final d = s.data as T;
        if (hideWhenEmpty && d is List && d.isEmpty) return const SizedBox.shrink();
        return builder(d);
    }
  }

  Widget _recommended(BuildContext context, Section<List<Recommendation>> s) => _section<List<Recommendation>>(s, hideWhenEmpty: true, builder: (d) {
        final songs = [for (final r in d) r.song];
        return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Padding(padding: const EdgeInsets.fromLTRB(16, 20, 16, 4), child: Text('Recommended for you', style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w800))),
          for (var i = 0; i < d.length && i < 6; i++)
            SongTile(song: d[i].song, queue: songs, index: i, source: 'recommendation', trailing: d[i].reasons.isEmpty ? null : Tooltip(message: d[i].reasons.join(' · '), child: const Padding(padding: EdgeInsets.all(8), child: Icon(Icons.info_outline_rounded, size: 18)))),
        ]);
      });

  Widget _songs(BuildContext context, String title, Section<List<Song>> s, {bool numbered = false}) => _section<List<Song>>(s, hideWhenEmpty: true, builder: (d) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Padding(padding: const EdgeInsets.fromLTRB(16, 20, 16, 4), child: Text(title, style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w800))),
        for (var i = 0; i < d.length; i++) SongTile(song: d[i], queue: d, index: i, source: 'home', showIndex: numbered),
      ]));
}

/// Notifications entry with the unread count. The count is announced to screen readers, not just drawn.
class _BellButton extends StatelessWidget {
  const _BellButton();
  @override
  Widget build(BuildContext context) => BlocSelector<NotificationsCubit, NotificationsState, int>(
        selector: (s) => s.unread,
        builder: (context, unread) => IconButton(
          tooltip: unread == 0 ? 'Notifications' : 'Notifications, $unread unread',
          icon: Badge(isLabelVisible: unread > 0, label: Text(unread > 99 ? '99+' : '$unread'), child: const Icon(Icons.notifications_none_rounded)),
          onPressed: () => context.push('/notifications'),
        ),
      );
}
