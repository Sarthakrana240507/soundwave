import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../../common/widgets/states.dart';
import '../../../../core/error/app_exception.dart';
import '../../../../core/utils/format.dart';
import '../../../player/presentation/bloc/player_cubit.dart';
import '../../../playlist/presentation/widgets/playlist_dialogs.dart';
import '../../domain/downloads.dart';
import '../bloc/downloads_cubit.dart';
import '../widgets/download_widgets.dart';

/// "Downloads" tab: everything saved on this device. Works fully offline (it reads the local index only).
class DownloadsView extends StatelessWidget {
  const DownloadsView({super.key});

  Future<void> _sync(BuildContext context) async {
    final cubit = context.read<DownloadsCubit>();
    final messenger = ScaffoldMessenger.of(context);
    final errorColor = Theme.of(context).colorScheme.error;
    try {
      final msg = await cubit.sync();
      messenger.showSnackBar(SnackBar(content: Text(msg)));
    } catch (e) {
      final err = e is AppException && e.isNetwork ? 'You appear to be offline. Licenses renew the next time you connect.' : AppException.from(e).message;
      messenger.showSnackBar(SnackBar(content: Text(err), backgroundColor: errorColor));
    }
  }

  @override
  Widget build(BuildContext context) {
    final cubit = context.read<DownloadsCubit>();
    if (!cubit.supported) {
      return const EmptyView(title: 'Downloads are on the mobile apps', body: 'Install SoundWave on your phone to save music for offline listening.', icon: Icons.phone_android_rounded);
    }
    return BlocBuilder<DownloadsCubit, List<DownloadItem>>(
      builder: (context, items) {
        if (items.isEmpty) {
          return const EmptyView(title: 'Nothing downloaded yet', body: 'Use "Download" on an album or playlist, or from any song\'s ⋮ menu. Premium feature.', icon: Icons.download_for_offline_outlined);
        }
        final muted = Theme.of(context).colorScheme.onSurfaceVariant;
        final playable = cubit.playable;
        final stalled = items.any((i) => i.status == DownloadStatus.paused || i.status == DownloadStatus.failed);
        return RefreshIndicator(
          onRefresh: () => _sync(context),
          child: ListView(children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 12, 8, 4),
              child: Row(children: [
                Expanded(child: Text('${items.length} ${items.length == 1 ? 'song' : 'songs'} · ${fmtBytes(cubit.storedBytes)}', style: TextStyle(color: muted))),
                if (playable.isNotEmpty) FilledButton.icon(onPressed: () => context.read<PlayerCubit>().play(playable, source: 'downloads'), icon: const Icon(Icons.play_arrow_rounded), label: const Text('Play')),
                PopupMenuButton<String>(
                  tooltip: 'Download options',
                  onSelected: (v) async {
                    if (v == 'sync') return _sync(context);
                    if (v == 'resume') return cubit.resumeAll();
                    if (await confirm(context, title: 'Remove all downloads?', body: 'This deletes the offline copies from this device.', action: 'Remove all')) await cubit.removeAll();
                  },
                  itemBuilder: (_) => [
                    const PopupMenuItem(value: 'sync', child: Text('Check licenses now')),
                    if (stalled) const PopupMenuItem(value: 'resume', child: Text('Resume all')),
                    const PopupMenuItem(value: 'clear', child: Text('Remove all downloads')),
                  ],
                ),
              ]),
            ),
            for (final i in items) _Row(item: i, queue: playable),
            const SizedBox(height: 80),
          ]),
        );
      },
    );
  }
}

class _Row extends StatelessWidget {
  const _Row({required this.item, required this.queue});
  final DownloadItem item;
  final List<dynamic> queue;

  @override
  Widget build(BuildContext context) {
    final cubit = context.read<DownloadsCubit>();
    final scheme = Theme.of(context).colorScheme;
    final s = item.song;
    final expired = item.status == DownloadStatus.completed && !(cubit.manager?.isDownloaded(s.id) ?? false);
    final (String sub, Widget trailing) = switch (item.status) {
      DownloadStatus.completed when expired => ('License expired — connect to the internet to renew', Icon(Icons.sync_problem_rounded, color: scheme.error)),
      DownloadStatus.completed => ('${s.artistName} · ${fmtTime(s.durationSec)}', Icon(Icons.download_done_rounded, color: scheme.primary)),
      DownloadStatus.queued => ('Waiting…', const Icon(Icons.schedule_rounded)),
      DownloadStatus.downloading => (
          '${((item.progress ?? 0) * 100).round()}% · ${fmtBytes(item.receivedBytes)}',
          IconButton(tooltip: 'Pause ${s.title}', icon: const Icon(Icons.pause_circle_outline_rounded), onPressed: () => cubit.pause(s.id)),
        ),
      DownloadStatus.paused => ('Paused · ${fmtBytes(item.receivedBytes)}', IconButton(tooltip: 'Resume ${s.title}', icon: const Icon(Icons.play_circle_outline_rounded), onPressed: () => cubit.resume(s.id))),
      DownloadStatus.failed => (item.error ?? 'Download failed', IconButton(tooltip: 'Retry ${s.title}', icon: Icon(Icons.refresh_rounded, color: scheme.error), onPressed: () => cubit.resume(s.id))),
    };
    return Dismissible(
      key: ValueKey('dl-${s.id}'),
      direction: DismissDirection.endToStart,
      background: Container(color: scheme.error, alignment: Alignment.centerRight, padding: const EdgeInsets.only(right: 20), child: const Icon(Icons.delete_outline_rounded, color: Colors.white)),
      onDismissed: (_) => cubit.remove(s.id),
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        ListTile(
          leading: Cover(id: s.id, title: s.title, url: s.coverUrl, size: 48, radius: 10),
          title: Text(s.title, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w600)),
          subtitle: Text(sub, maxLines: 1, overflow: TextOverflow.ellipsis, style: item.status == DownloadStatus.failed || expired ? TextStyle(color: scheme.error) : null),
          trailing: trailing,
          onTap: item.status == DownloadStatus.completed && !expired
              ? () {
                  final playable = cubit.playable;
                  context.read<PlayerCubit>().play(playable, index: playable.indexWhere((x) => x.id == s.id), source: 'downloads');
                }
              : null,
        ),
        if (item.status == DownloadStatus.downloading) LinearProgressIndicator(value: item.progress, minHeight: 2),
      ]),
    );
  }
}
