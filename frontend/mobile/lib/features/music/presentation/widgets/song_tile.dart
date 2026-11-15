import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';

import '../../../../common/widgets/states.dart';
import '../../../../core/utils/format.dart';
import '../../../player/presentation/bloc/player_cubit.dart';
import '../../domain/entities.dart';
import '../../../playlist/presentation/widgets/playlist_dialogs.dart';
import '../../../downloads/domain/downloads.dart';
import '../../../downloads/presentation/bloc/downloads_cubit.dart';
import '../../../downloads/presentation/widgets/download_widgets.dart';
import '../bloc/liked_cubit.dart';

class LikeButton extends StatelessWidget {
  const LikeButton({super.key, required this.songId});
  final String songId;
  @override
  Widget build(BuildContext context) => BlocBuilder<LikedCubit, Set<String>>(
        buildWhen: (a, b) => a.contains(songId) != b.contains(songId),
        builder: (context, liked) {
          final on = liked.contains(songId);
          return IconButton(
            tooltip: on ? 'Remove from liked songs' : 'Save to liked songs',
            isSelected: on,
            icon: Icon(on ? Icons.favorite_rounded : Icons.favorite_border_rounded, color: on ? Theme.of(context).colorScheme.primary : null),
            onPressed: () async {
              final cubit = context.read<LikedCubit>();
              await cubit.toggle(songId);
              if (context.mounted && cubit.lastError != null) showToast(context, cubit.lastError!, error: true);
            },
          );
        },
      );
}

class SongTile extends StatelessWidget {
  const SongTile({super.key, required this.song, required this.queue, required this.index, required this.source, this.showIndex = false, this.trailing});
  final Song song;
  final List<Song> queue;
  final int index;
  final String source;
  final bool showIndex;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    final player = context.read<PlayerCubit>();
    final scheme = Theme.of(context).colorScheme;
    return BlocSelector<PlayerCubit, dynamic, ({bool active, bool playing})>(
      bloc: player,
      selector: (s) => (active: s.current?.id == song.id, playing: s.playing as bool),
      builder: (context, st) => Semantics(
        label: '${song.title} by ${song.artistName}, ${fmtTime(song.durationSec)}${song.premiumOnly ? ', Premium' : ''}',
        child: ListTile(
          onTap: () => st.active ? player.toggle() : player.play(queue, index: index, source: source),
          leading: showIndex
              ? SizedBox(width: 28, child: Center(child: st.active && st.playing ? Icon(Icons.equalizer_rounded, color: scheme.primary) : Text('${index + 1}', style: TextStyle(color: scheme.onSurfaceVariant))))
              : Cover(id: song.id, title: song.title, url: song.coverUrl, size: 48, radius: 10),
          title: Row(children: [
            Flexible(child: Text(song.title, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontWeight: FontWeight.w600, color: st.active ? scheme.primary : null))),
            if (song.explicit) const Padding(padding: EdgeInsets.only(left: 6), child: Icon(Icons.explicit_rounded, size: 16)),
            if (song.premiumOnly) Padding(padding: const EdgeInsets.only(left: 6), child: Icon(Icons.workspace_premium_rounded, size: 16, color: scheme.secondary)),
          ]),
          subtitle: Text(song.artistName, maxLines: 1, overflow: TextOverflow.ellipsis),
          trailing: Row(mainAxisSize: MainAxisSize.min, children: [
            ?trailing,
            LikeButton(songId: song.id),
            PopupMenuButton<String>(
              tooltip: 'More options for ${song.title}',
              onSelected: (v) {
                switch (v) {
                  case 'next':
                    player.playNext(song);
                    showToast(context, 'Playing next');
                  case 'queue':
                    player.addToQueue(song);
                    showToast(context, 'Added to queue');
                  case 'download':
                    startDownload(context, DownloadTarget.song(song.id), known: [song]);
                  case 'undownload':
                    context.read<DownloadsCubit>().remove(song.id);
                    showToast(context, 'Removed download');
                  case 'playlist':
                    showAddToPlaylist(context, songId: song.id, songTitle: song.title);
                  case 'artist':
                    context.push('/artist/${song.artist!.id}');
                  case 'album':
                    context.push('/album/${song.albumId}');
                }
              },
              itemBuilder: (_) => [
                const PopupMenuItem(value: 'next', child: Text('Play next')),
                const PopupMenuItem(value: 'queue', child: Text('Add to queue')),
                const PopupMenuItem(value: 'playlist', child: Text('Add to playlist')),
                if (context.read<DownloadsCubit>().supported)
                  context.read<DownloadsCubit>().has(song.id)
                      ? const PopupMenuItem(value: 'undownload', child: Text('Remove download'))
                      : const PopupMenuItem(value: 'download', child: Text('Download')),
                if (song.artist != null) const PopupMenuItem(value: 'artist', child: Text('Go to artist')),
                if (song.albumId != null) const PopupMenuItem(value: 'album', child: Text('Go to album')),
              ],
            ),
          ]),
        ),
      ),
    );
  }
}
