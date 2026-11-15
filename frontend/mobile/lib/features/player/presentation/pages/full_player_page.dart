import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';

import '../../../../common/widgets/states.dart';
import '../../../music/domain/entities.dart';
import '../../../music/presentation/widgets/song_tile.dart';
import '../../domain/playback.dart';
import '../bloc/player_cubit.dart';
import '../widgets/player_widgets.dart';

class FullPlayerPage extends StatefulWidget {
  const FullPlayerPage({super.key, this.loadLyrics});

  /// Fetches lyrics for a song (the list endpoint omits them). Null disables the lyrics tab.
  final Future<List<LyricLine>> Function(String songId)? loadLyrics;
  @override
  State<FullPlayerPage> createState() => _FullPlayerPageState();
}

class _FullPlayerPageState extends State<FullPlayerPage> {
  bool _lyrics = false;

  @override
  Widget build(BuildContext context) => BlocBuilder<PlayerCubit, PlayerSnapshot>(
        buildWhen: (a, b) => a.current?.id != b.current?.id || a.speed != b.speed || a.volume != b.volume,
        builder: (context, s) {
          final song = s.current;
          if (song == null) {
            return Scaffold(appBar: AppBar(leading: IconButton(tooltip: 'Close player', icon: const Icon(Icons.keyboard_arrow_down_rounded), onPressed: () => context.pop())), body: const EmptyView(title: 'Nothing is playing', body: 'Pick a song to get started.'));
          }
          final p = context.read<PlayerCubit>();
          return Scaffold(
            appBar: AppBar(
              leading: IconButton(tooltip: 'Close player', icon: const Icon(Icons.keyboard_arrow_down_rounded, size: 32), onPressed: () => context.pop()),
              title: Text(s.source.isEmpty ? 'Now playing' : s.source, style: const TextStyle(fontSize: 13), overflow: TextOverflow.ellipsis),
              centerTitle: true,
              actions: [
                if (widget.loadLyrics != null) IconButton(tooltip: _lyrics ? 'Show artwork' : 'Show lyrics', isSelected: _lyrics, icon: const Icon(Icons.lyrics_outlined), onPressed: () => setState(() => _lyrics = !_lyrics)),
                IconButton(tooltip: 'Queue', icon: const Icon(Icons.queue_music_rounded), onPressed: () => showModalBottomSheet<void>(context: context, isScrollControlled: true, showDragHandle: true, builder: (_) => BlocProvider.value(value: p, child: const QueueSheet()))),
              ],
            ),
            body: SafeArea(
              child: Column(children: [
                Expanded(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: _lyrics && widget.loadLyrics != null ? _Lyrics(songId: song.id, load: widget.loadLyrics!) : Center(child: AspectRatio(aspectRatio: 1, child: Cover(id: song.id, title: song.title, url: song.coverUrl, radius: 20))),
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 24),
                  child: Row(children: [
                    Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(song.title, maxLines: 1, overflow: TextOverflow.ellipsis, style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800)), GestureDetector(onTap: song.artist == null ? null : () { context.pop(); context.push('/artist/${song.artist!.id}'); }, child: Text(song.artistName, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant)))])),
                    LikeButton(songId: song.id),
                  ]),
                ),
                const SeekBar(),
                const TransportControls(),
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 4, 16, 12),
                  child: Row(children: [
                    PopupMenuButton<double>(tooltip: 'Playback speed', initialValue: s.speed, onSelected: p.setSpeed, itemBuilder: (_) => [for (final v in const [0.75, 1.0, 1.25, 1.5, 2.0]) PopupMenuItem(value: v, child: Text('$v×'))], child: Padding(padding: const EdgeInsets.all(12), child: Text('${s.speed}×', style: const TextStyle(fontWeight: FontWeight.w700)))),
                    const Spacer(),
                    const Icon(Icons.volume_down_rounded, size: 20),
                    SizedBox(width: 140, child: Slider(value: s.volume, onChanged: p.setVolume, semanticFormatterCallback: (v) => 'Volume ${(v * 100).round()} percent')),
                    const Icon(Icons.volume_up_rounded, size: 20),
                  ]),
                ),
              ]),
            ),
          );
        },
      );
}

class _Lyrics extends StatelessWidget {
  const _Lyrics({required this.songId, required this.load});
  final String songId;
  final Future<List<LyricLine>> Function(String) load;
  @override
  Widget build(BuildContext context) => FutureBuilder<List<LyricLine>>(
        key: ValueKey(songId),
        future: load(songId),
        builder: (context, snap) {
          if (snap.connectionState != ConnectionState.done) return const Center(child: CircularProgressIndicator());
          if (snap.hasError) return const Center(child: Text("Couldn't load lyrics."));
          final lines = snap.data ?? const [];
          if (lines.isEmpty) return const Center(child: Text('No lyrics for this track.'));
          return BlocBuilder<PlayerCubit, PlayerSnapshot>(
            buildWhen: (a, b) => _active(lines, a.position) != _active(lines, b.position),
            builder: (context, s) {
              final active = _active(lines, s.position);
              return ListView.builder(
                itemCount: lines.length,
                itemBuilder: (_, i) => Padding(padding: const EdgeInsets.symmetric(vertical: 8), child: Text(lines[i].text, style: TextStyle(fontSize: 24, fontWeight: FontWeight.w800, color: i == active ? null : Theme.of(context).colorScheme.onSurface.withValues(alpha: 0.4)))),
              );
            },
          );
        },
      );

  static int _active(List<LyricLine> lines, Duration pos) {
    var a = -1;
    for (var i = 0; i < lines.length; i++) {
      if (lines[i].timeMs <= pos.inMilliseconds) a = i;
    }
    return a;
  }
}
