import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';

import '../../../../common/widgets/states.dart';
import '../../../../core/utils/format.dart';
import '../../../music/presentation/widgets/song_tile.dart';
import '../../domain/playback.dart';
import '../../domain/queue_model.dart';
import '../bloc/player_cubit.dart';

class MiniPlayer extends StatelessWidget {
  const MiniPlayer({super.key});
  @override
  Widget build(BuildContext context) => BlocBuilder<PlayerCubit, PlayerSnapshot>(
        buildWhen: (a, b) => a.current?.id != b.current?.id || a.playing != b.playing || a.loading != b.loading || (a.position.inSeconds != b.position.inSeconds),
        builder: (context, s) {
          final song = s.current;
          if (song == null) return const SizedBox.shrink();
          final scheme = Theme.of(context).colorScheme;
          final progress = s.duration.inMilliseconds == 0 ? 0.0 : (s.position.inMilliseconds / s.duration.inMilliseconds).clamp(0.0, 1.0);
          return Material(
            color: scheme.surfaceContainerHighest,
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              InkWell(
                onTap: () => context.push('/player'),
                child: Semantics(
                  label: 'Now playing: ${song.title} by ${song.artistName}. Open full screen player.',
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(12, 8, 4, 8),
                    child: Row(children: [
                      Cover(id: song.id, title: song.title, url: song.coverUrl, size: 44, radius: 8),
                      const SizedBox(width: 12),
                      Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(song.title, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w700)), Text(song.artistName, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 13, color: scheme.onSurfaceVariant))])),
                      LikeButton(songId: song.id),
                      s.loading && s.playing
                          ? const SizedBox(width: 48, height: 48, child: Padding(padding: EdgeInsets.all(13), child: CircularProgressIndicator(strokeWidth: 2.5)))
                          : IconButton(tooltip: s.playing ? 'Pause' : 'Play', iconSize: 30, icon: Icon(s.playing ? Icons.pause_rounded : Icons.play_arrow_rounded), onPressed: () => context.read<PlayerCubit>().toggle()),
                      IconButton(tooltip: 'Next', icon: const Icon(Icons.skip_next_rounded), onPressed: () => context.read<PlayerCubit>().next()),
                    ]),
                  ),
                ),
              ),
              ExcludeSemantics(child: LinearProgressIndicator(value: progress, minHeight: 2, backgroundColor: Colors.transparent)),
            ]),
          );
        },
      );
}

class SeekBar extends StatefulWidget {
  const SeekBar({super.key});
  @override
  State<SeekBar> createState() => _SeekBarState();
}

class _SeekBarState extends State<SeekBar> {
  double? _drag;
  @override
  Widget build(BuildContext context) => BlocBuilder<PlayerCubit, PlayerSnapshot>(
        buildWhen: (a, b) => a.position != b.position || a.duration != b.duration,
        builder: (context, s) {
          final max = s.duration.inMilliseconds.toDouble().clamp(1.0, double.infinity);
          final value = (_drag ?? s.position.inMilliseconds.toDouble()).clamp(0.0, max);
          return Column(children: [
            Slider(
              value: value, max: max,
              semanticFormatterCallback: (v) => '${fmtTime(v / 1000)} of ${fmtTime(max / 1000)}',
              onChanged: s.duration == Duration.zero ? null : (v) => setState(() => _drag = v),
              onChangeEnd: (v) {
                context.read<PlayerCubit>().seek(Duration(milliseconds: v.round()));
                setState(() => _drag = null);
              },
            ),
            Padding(padding: const EdgeInsets.symmetric(horizontal: 24), child: Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [Text(fmtTime(value / 1000)), Text(fmtTime(max / 1000))])),
          ]);
        },
      );
}

class TransportControls extends StatelessWidget {
  const TransportControls({super.key});
  @override
  Widget build(BuildContext context) => BlocBuilder<PlayerCubit, PlayerSnapshot>(
        buildWhen: (a, b) => a.playing != b.playing || a.loading != b.loading || a.shuffle != b.shuffle || a.repeat != b.repeat,
        builder: (context, s) {
          final p = context.read<PlayerCubit>();
          final primary = Theme.of(context).colorScheme.primary;
          return Row(mainAxisAlignment: MainAxisAlignment.spaceEvenly, children: [
            IconButton(tooltip: s.shuffle ? 'Disable shuffle' : 'Enable shuffle', isSelected: s.shuffle, icon: Icon(Icons.shuffle_rounded, color: s.shuffle ? primary : null), onPressed: p.toggleShuffle),
            IconButton(tooltip: 'Previous', iconSize: 36, icon: const Icon(Icons.skip_previous_rounded), onPressed: p.previous),
            Semantics(
              button: true, label: s.playing ? 'Pause' : 'Play',
              child: GestureDetector(
                onTap: p.toggle,
                child: Container(
                  width: 68, height: 68,
                  decoration: BoxDecoration(shape: BoxShape.circle, gradient: LinearGradient(colors: [primary, Theme.of(context).colorScheme.secondary])),
                  child: s.loading && s.playing ? const Padding(padding: EdgeInsets.all(22), child: CircularProgressIndicator(strokeWidth: 3, color: Colors.black)) : Icon(s.playing ? Icons.pause_rounded : Icons.play_arrow_rounded, size: 36, color: Colors.black),
                ),
              ),
            ),
            IconButton(tooltip: 'Next', iconSize: 36, icon: const Icon(Icons.skip_next_rounded), onPressed: p.next),
            IconButton(
              tooltip: 'Repeat: ${s.repeat.name}', isSelected: s.repeat != RepeatSetting.off,
              icon: Icon(s.repeat == RepeatSetting.one ? Icons.repeat_one_rounded : Icons.repeat_rounded, color: s.repeat != RepeatSetting.off ? primary : null),
              onPressed: p.cycleRepeat,
            ),
          ]);
        },
      );
}

class QueueSheet extends StatelessWidget {
  const QueueSheet({super.key});
  @override
  Widget build(BuildContext context) => BlocBuilder<PlayerCubit, PlayerSnapshot>(
        builder: (context, s) => DraggableScrollableSheet(
          expand: false, initialChildSize: 0.7, maxChildSize: 0.95,
          builder: (context, controller) => Column(children: [
            Padding(padding: const EdgeInsets.fromLTRB(20, 8, 8, 0), child: Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [Text('Queue', style: Theme.of(context).textTheme.titleLarge), TextButton(onPressed: s.hasQueue ? () { context.read<PlayerCubit>().stop(); Navigator.of(context).pop(); } : null, child: const Text('Clear'))])),
            Expanded(
              child: s.queue.isEmpty
                  ? const EmptyView(title: 'Nothing queued', icon: Icons.queue_music_rounded)
                  : ListView.builder(
                      controller: controller, itemCount: s.queue.length,
                      itemBuilder: (_, i) {
                        final song = s.queue[i];
                        final current = i == s.index;
                        return ListTile(
                          selected: current,
                          leading: Text('${i + 1}', style: const TextStyle(fontWeight: FontWeight.w600)),
                          title: Text(song.title, maxLines: 1, overflow: TextOverflow.ellipsis),
                          subtitle: Text(song.artistName, maxLines: 1, overflow: TextOverflow.ellipsis),
                          trailing: current ? const Icon(Icons.equalizer_rounded) : IconButton(tooltip: 'Remove ${song.title} from queue', icon: const Icon(Icons.close_rounded), onPressed: () => context.read<PlayerCubit>().removeAt(i)),
                          onTap: () => context.read<PlayerCubit>().jump(i),
                        );
                      },
                    ),
            ),
          ]),
        ),
      );
}
