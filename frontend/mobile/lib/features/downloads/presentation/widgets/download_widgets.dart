import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';

import '../../../../core/error/app_exception.dart';
import '../../../music/domain/entities.dart';
import '../../domain/downloads.dart';
import '../bloc/downloads_cubit.dart';

/// Starts a download and explains any server refusal in plain words (with a path to Premium when that is the reason).
Future<void> startDownload(BuildContext context, DownloadTarget target, {List<Song> known = const []}) async {
  final cubit = context.read<DownloadsCubit>();
  final router = GoRouter.of(context);
  final messenger = ScaffoldMessenger.of(context);
  final scheme = Theme.of(context).colorScheme;
  try {
    final msg = await cubit.download(target, known: known);
    messenger.hideCurrentSnackBar();
    messenger.showSnackBar(SnackBar(content: Text(msg)));
  } catch (e) {
    final err = AppException.from(e);
    messenger.hideCurrentSnackBar();
    if (err.code == 'PREMIUM_REQUIRED') {
      messenger.showSnackBar(SnackBar(
        content: const Text('Offline downloads are a Premium feature.'),
        action: SnackBarAction(label: 'See plans', onPressed: () => router.go('/premium')),
      ));
    } else {
      messenger.showSnackBar(SnackBar(content: Text(err.code == 'QUOTA_EXCEEDED' ? 'Download limit reached. Remove some downloads to make room.' : err.message), backgroundColor: scheme.error));
    }
  }
}

/// For an album or playlist: shows whether everything is saved, and starts/cancels accordingly.
class DownloadAllButton extends StatelessWidget {
  const DownloadAllButton({super.key, required this.target, required this.songs});
  final DownloadTarget target;
  final List<Song> songs;

  @override
  Widget build(BuildContext context) {
    final cubit = context.read<DownloadsCubit>();
    if (!cubit.supported || songs.isEmpty) return const SizedBox.shrink();
    return BlocBuilder<DownloadsCubit, List<DownloadItem>>(
      builder: (context, items) {
        final mine = [for (final s in songs) items.where((i) => i.songId == s.id).firstOrNull];
        final done = mine.where((i) => i?.status == DownloadStatus.completed).length;
        final busy = mine.any((i) => i != null && i.isActive);
        final all = done == songs.length;
        return OutlinedButton.icon(
          onPressed: busy ? null : (all ? null : () => startDownload(context, target, known: songs)),
          icon: busy
              ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
              : Icon(all ? Icons.download_done_rounded : Icons.download_rounded),
          label: Text(all ? 'Downloaded' : busy ? 'Downloading…' : done > 0 ? 'Download rest' : 'Download'),
        );
      },
    );
  }
}

String fmtBytes(int b) {
  if (b < 1024) return '$b B';
  if (b < 1024 * 1024) return '${(b / 1024).toStringAsFixed(0)} KB';
  return '${(b / 1024 / 1024).toStringAsFixed(1)} MB';
}
