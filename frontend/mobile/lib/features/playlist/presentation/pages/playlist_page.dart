import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';

import '../../../../common/widgets/states.dart';
import '../../../../core/di/injection.dart';
import '../../../../core/utils/format.dart';
import '../../../music/presentation/widgets/song_tile.dart';
import '../../../player/presentation/bloc/player_cubit.dart';
import '../../../downloads/domain/downloads.dart';
import '../../../downloads/presentation/widgets/download_widgets.dart';
import '../../domain/playlist.dart';
import '../bloc/playlist_cubits.dart';
import '../widgets/playlist_dialogs.dart';

class PlaylistPage extends StatelessWidget {
  const PlaylistPage({super.key, required this.id});
  final String id;

  @override
  Widget build(BuildContext context) => BlocProvider(
    create: (_) => PlaylistDetailCubit(getIt<PlaylistRepository>(), id)..load(),
    child: const _PlaylistView(),
  );
}

class _PlaylistView extends StatelessWidget {
  const _PlaylistView();

  Future<void> _menu(BuildContext context, String v, PlaylistDetail d) async {
    final cubit = context.read<PlaylistDetailCubit>();
    final lists = context.read<PlaylistsCubit>();
    final router = GoRouter.of(context);
    switch (v) {
      case 'edit':
        await showPlaylistForm(
          context,
          title: 'Edit playlist',
          name: d.brief.name,
          description: d.brief.description ?? '',
          public: d.brief.visibility == 'public',
          confirmLabel: 'Save',
          onSubmit: (n, desc, p) async {
            await cubit.rename(name: n, description: desc, public: p);
            return null; // failures surface as a notice and roll back; the dialog closes either way
          },
        );
        if (cubit.state.detail != null) lists.upsert(cubit.state.detail!.brief);
      case 'duplicate':
        try {
          final copy = await cubit.repo.duplicate(d.brief.id);
          lists.load();
          if (context.mounted) showToast(context, 'Copied to "${copy.name}"');
          router.push('/playlist/${copy.id}');
        } catch (e) {
          if (context.mounted) {
            showToast(
              context,
              'Could not duplicate the playlist.',
              error: true,
            );
          }
        }
      case 'history':
        if (context.mounted) _history(context, cubit);
      case 'delete':
        if (!await confirm(
          context,
          title: 'Delete "${d.brief.name}"?',
          body:
              'This permanently removes the playlist for everyone who follows it.',
          action: 'Delete',
        )) {
          return;
        }
        try {
          await lists.delete(d.brief.id);
          router.pop();
        } catch (e) {
          if (context.mounted) {
            showToast(context, 'Could not delete the playlist.', error: true);
          }
        }
    }
  }

  void _history(BuildContext context, PlaylistDetailCubit cubit) =>
      showModalBottomSheet<void>(
        context: context,
        showDragHandle: true,
        isScrollControlled: true,
        builder: (_) => SafeArea(
          child: FutureBuilder<List<HistoryEntry>>(
            future: cubit.history(),
            builder: (c, snap) {
              if (!snap.hasData && !snap.hasError) {
                return const SizedBox(
                  height: 180,
                  child: Center(child: CircularProgressIndicator()),
                );
              }
              if (snap.hasError) {
                return const Padding(
                  padding: EdgeInsets.all(24),
                  child: Text('Could not load the history.'),
                );
              }
              final items = snap.data!;
              return ConstrainedBox(
                constraints: BoxConstraints(
                  maxHeight: MediaQuery.sizeOf(c).height * 0.7,
                ),
                child: ListView(
                  shrinkWrap: true,
                  children: [
                    Padding(
                      padding: const EdgeInsets.fromLTRB(20, 0, 20, 8),
                      child: Text(
                        'Version history',
                        style: Theme.of(c).textTheme.titleMedium?.copyWith(
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                    ),
                    for (final h in items)
                      ListTile(
                        dense: true,
                        title: Text('v${h.version} · ${_label(h.action)}'),
                        subtitle: Text(
                          [
                            ?h.by,
                            if (h.at != null)
                              h.at!.toLocal().toString().split('.').first,
                          ].join(' · '),
                        ),
                      ),
                  ],
                ),
              );
            },
          ),
        ),
      );

  static String _label(String a) => switch (a) {
    'create' => 'Created',
    'add' => 'Songs added',
    'remove' => 'Song removed',
    'reorder' => 'Reordered',
    'rename' => 'Details edited',
    _ => a,
  };

  @override
  Widget build(
    BuildContext context,
  ) => BlocConsumer<PlaylistDetailCubit, PlaylistDetailState>(
    listenWhen: (a, b) => a.noticeId != b.noticeId && b.notice != null,
    listener: (context, s) =>
        showToast(context, s.notice!, error: s.noticeIsError),
    builder: (context, st) {
      final d = st.detail;
      if (st.loading && d == null) {
        return Scaffold(appBar: AppBar(), body: const ListSkeleton());
      }
      if (d == null) {
        return Scaffold(
          appBar: AppBar(),
          body: ErrorView(
            error: st.error!,
            onRetry: context.read<PlaylistDetailCubit>().load,
          ),
        );
      }
      final b = d.brief;
      final muted = Theme.of(context).colorScheme.onSurfaceVariant;
      final total = d.tracks.fold<int>(0, (a, s) => a + s.durationSec);
      return Scaffold(
        appBar: AppBar(
          actions: [
            if (st.saving > 0)
              const Padding(
                padding: EdgeInsets.all(16),
                child: SizedBox(
                  width: 16,
                  height: 16,
                  child: CircularProgressIndicator(strokeWidth: 2),
                ),
              ),
            if (!b.isOwner)
              IconButton(
                tooltip: d.isFollowing
                    ? 'Unfollow playlist'
                    : 'Follow playlist',
                icon: Icon(
                  d.isFollowing
                      ? Icons.check_circle_rounded
                      : Icons.add_circle_outline_rounded,
                ),
                onPressed: context.read<PlaylistDetailCubit>().toggleFollow,
              ),
            PopupMenuButton<String>(
              tooltip: 'Playlist options',
              onSelected: (v) => _menu(context, v, d),
              itemBuilder: (_) => [
                if (b.isOwner)
                  const PopupMenuItem(
                    value: 'edit',
                    child: Text('Edit details'),
                  ),
                const PopupMenuItem(
                  value: 'duplicate',
                  child: Text('Make a copy'),
                ),
                const PopupMenuItem(
                  value: 'history',
                  child: Text('Version history'),
                ),
                if (b.isOwner)
                  const PopupMenuItem(
                    value: 'delete',
                    child: Text('Delete playlist'),
                  ),
              ],
            ),
          ],
        ),
        body: RefreshIndicator(
          onRefresh: () =>
              context.read<PlaylistDetailCubit>().load(quiet: true),
          child: CustomScrollView(
            slivers: [
              SliverToBoxAdapter(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
                  child: Row(
                    children: [
                      Cover(
                        id: b.id,
                        title: b.name,
                        url: b.coverUrl,
                        size: 110,
                        radius: 14,
                      ),
                      const SizedBox(width: 16),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              b.name,
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: Theme.of(context).textTheme.titleLarge
                                  ?.copyWith(fontWeight: FontWeight.w900),
                            ),
                            if ((b.description ?? '').isNotEmpty)
                              Text(
                                b.description!,
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(color: muted),
                              ),
                            const SizedBox(height: 4),
                            Text(
                              [
                                if (!b.isOwner && b.ownerName != null)
                                  'by ${b.ownerName}',
                                '${d.tracks.length} ${d.tracks.length == 1 ? 'song' : 'songs'}',
                                if (total > 0) fmtTime(total),
                                b.visibility == 'public' ? 'Public' : 'Private',
                              ].join(' · '),
                              style: TextStyle(color: muted, fontSize: 12),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              SliverToBoxAdapter(
                child: Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 16,
                    vertical: 8,
                  ),
                  child: Row(
                    children: [
                      FilledButton.icon(
                        onPressed: d.tracks.isEmpty
                            ? null
                            : () => context.read<PlayerCubit>().play(
                                d.tracks,
                                source: 'playlist',
                              ),
                        icon: const Icon(Icons.play_arrow_rounded),
                        label: const Text('Play'),
                      ),
                      const SizedBox(width: 8),
                      DownloadAllButton(target: DownloadTarget.playlist(b.id), songs: d.tracks),
                    ],
                  ),
                ),
              ),
              if (d.tracks.isEmpty)
                SliverFillRemaining(
                  hasScrollBody: false,
                  child: EmptyView(
                    title: 'This playlist is empty',
                    body: b.canEdit
                        ? 'Use the "⋮" menu on any song and choose "Add to playlist".'
                        : 'Nothing here yet.',
                    icon: Icons.queue_music_rounded,
                  ),
                )
              else if (b.canEdit)
                SliverReorderableList(
                  itemCount: d.tracks.length,
                  onReorder: context.read<PlaylistDetailCubit>().reorder,
                  itemBuilder: (context, i) {
                    final s = d.tracks[i];
                    return Dismissible(
                      key: ValueKey('t-${s.id}'),
                      direction: DismissDirection.endToStart,
                      background: Container(
                        color: Theme.of(context).colorScheme.error,
                        alignment: Alignment.centerRight,
                        padding: const EdgeInsets.only(right: 20),
                        child: const Icon(
                          Icons.delete_outline_rounded,
                          color: Colors.white,
                        ),
                      ),
                      onDismissed: (_) =>
                          context.read<PlaylistDetailCubit>().removeSong(s.id),
                      child: SongTile(
                        song: s,
                        queue: d.tracks,
                        index: i,
                        source: 'playlist',
                        trailing: ReorderableDragStartListener(
                          index: i,
                          child: Tooltip(
                            message: 'Drag to reorder ${s.title}',
                            child: const Padding(
                              padding: EdgeInsets.all(8),
                              child: Icon(Icons.drag_handle_rounded),
                            ),
                          ),
                        ),
                      ),
                    );
                  },
                )
              else
                SliverList.builder(
                  itemCount: d.tracks.length,
                  itemBuilder: (_, i) => SongTile(
                    song: d.tracks[i],
                    queue: d.tracks,
                    index: i,
                    source: 'playlist',
                  ),
                ),
              const SliverToBoxAdapter(child: SizedBox(height: 90)),
            ],
          ),
        ),
      );
    },
  );
}
