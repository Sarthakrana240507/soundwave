import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';

import '../../../../common/widgets/media_card.dart';
import '../../../../common/widgets/states.dart';
import '../../../music/presentation/widgets/song_tile.dart';
import '../bloc/search_cubit.dart';

class SearchPage extends StatefulWidget {
  const SearchPage({super.key});
  @override
  State<SearchPage> createState() => _SearchPageState();
}

class _SearchPageState extends State<SearchPage> {
  final _controller = TextEditingController();
  @override
  void initState() {
    super.initState();
    context.read<SearchCubit>().loadLanding();
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  void _pick(String q) {
    _controller.text = q;
    context.read<SearchCubit>().submit(q);
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        body: SafeArea(
          child: Column(children: [
            Padding(
              padding: const EdgeInsets.all(16),
              child: TextField(
                controller: _controller, textInputAction: TextInputAction.search, autocorrect: false, maxLength: 100,
                decoration: InputDecoration(
                  hintText: 'What do you want to listen to?', counterText: '', prefixIcon: const Icon(Icons.search_rounded),
                  suffixIcon: ListenableBuilder(listenable: _controller, builder: (_, _) => _controller.text.isEmpty ? const SizedBox.shrink() : IconButton(tooltip: 'Clear search', icon: const Icon(Icons.close_rounded), onPressed: () { _controller.clear(); context.read<SearchCubit>().queryChanged(''); })),
                  contentPadding: const EdgeInsets.symmetric(vertical: 14),
                ),
                onChanged: context.read<SearchCubit>().queryChanged,
                onSubmitted: context.read<SearchCubit>().submit,
              ),
            ),
            Expanded(child: BlocBuilder<SearchCubit, SearchState>(builder: (context, s) => _body(context, s))),
          ]),
        ),
      );

  Widget _body(BuildContext context, SearchState s) {
    switch (s.phase) {
      case SearchPhase.idle:
        return ListView(children: [
          if (s.recent.isNotEmpty) ...[
            Padding(padding: const EdgeInsets.fromLTRB(16, 8, 8, 0), child: Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [Text('Recent searches', style: Theme.of(context).textTheme.titleMedium), TextButton(onPressed: context.read<SearchCubit>().clearRecent, child: const Text('Clear'))])),
            Padding(padding: const EdgeInsets.symmetric(horizontal: 12), child: Wrap(spacing: 8, children: [for (final r in s.recent) ActionChip(label: Text(r), onPressed: () => _pick(r))])),
          ],
          if (s.trending.isNotEmpty) ...[
            Padding(padding: const EdgeInsets.fromLTRB(16, 16, 16, 0), child: Text('Trending searches', style: Theme.of(context).textTheme.titleMedium)),
            Padding(padding: const EdgeInsets.symmetric(horizontal: 12), child: Wrap(spacing: 8, children: [for (final t in s.trending) ActionChip(avatar: const Icon(Icons.local_fire_department_rounded, size: 16), label: Text(t), onPressed: () => _pick(t))])),
          ],
          if (s.recent.isEmpty && s.trending.isEmpty) const Padding(padding: EdgeInsets.only(top: 80), child: EmptyView(title: 'Search SoundWave', body: 'Find songs, artists and albums.', icon: Icons.search_rounded)),
        ]);
      case SearchPhase.loading:
        return const ListSkeleton();
      case SearchPhase.failure:
        return ErrorView(error: s.error!, onRetry: () => context.read<SearchCubit>().submit(s.query));
      case SearchPhase.empty:
        return EmptyView(title: 'No results for “${s.query}”', body: 'Check the spelling or try fewer words.', icon: Icons.search_off_rounded);
      case SearchPhase.results:
        final r = s.results;
        return ListView(padding: const EdgeInsets.only(bottom: 24), children: [
          if (r.songs.isNotEmpty) ...[
            const _Header('Songs'),
            for (var i = 0; i < r.songs.length; i++) SongTile(song: r.songs[i], queue: r.songs, index: i, source: 'search'),
          ],
          if (r.artists.isNotEmpty) ...[const _Header('Artists'), SizedBox(height: 190, child: ListView(scrollDirection: Axis.horizontal, padding: const EdgeInsets.symmetric(horizontal: 10), children: [for (final a in r.artists) MediaCard(id: a.id, title: a.name, subtitle: 'Artist', imageUrl: a.imageUrl, round: true, onTap: () => context.push('/artist/${a.id}'))]))],
          if (r.albums.isNotEmpty) ...[const _Header('Albums'), SizedBox(height: 210, child: ListView(scrollDirection: Axis.horizontal, padding: const EdgeInsets.symmetric(horizontal: 10), children: [for (final a in r.albums) MediaCard(id: a.id, title: a.title, subtitle: a.artist?.name, imageUrl: a.coverUrl, onTap: () => context.push('/album/${a.id}'))]))],
          if (r.genres.isNotEmpty) ...[const _Header('Genres'), Padding(padding: const EdgeInsets.symmetric(horizontal: 12), child: Wrap(spacing: 8, children: [for (final g in r.genres) ActionChip(label: Text(g.name), onPressed: () => context.push('/genre/${g.id}?name=${Uri.encodeComponent(g.name)}'))]))],
        ]);
    }
  }
}

class _Header extends StatelessWidget {
  const _Header(this.text);
  final String text;
  @override
  Widget build(BuildContext context) => Padding(padding: const EdgeInsets.fromLTRB(16, 16, 16, 4), child: Semantics(header: true, child: Text(text, style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w800))));
}
