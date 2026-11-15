import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';

import '../../../../common/widgets/states.dart';
import '../../../../core/error/app_exception.dart';
import '../../domain/playlist.dart';
import '../bloc/playlist_cubits.dart';
import '../widgets/playlist_dialogs.dart';

/// "Playlists" tab of the library: everything the user owns or collaborates on.
class PlaylistsView extends StatelessWidget {
  const PlaylistsView({super.key});

  Future<void> _create(BuildContext context) async {
    final cubit = context.read<PlaylistsCubit>();
    final router = GoRouter.of(context);
    PlaylistBrief? made;
    final r = await showPlaylistForm(
      context,
      title: 'New playlist',
      confirmLabel: 'Create',
      onSubmit: (n, d, p) async {
        try {
          made = await cubit.create(n, description: d, public: p);
          return null;
        } catch (e) {
          return AppException.from(e).message;
        }
      },
    );
    if (r != null && made != null) router.push('/playlist/${made!.id}');
  }

  @override
  Widget build(
    BuildContext context,
  ) => BlocBuilder<PlaylistsCubit, PlaylistsState>(
    builder: (context, st) {
      if (st.loading) return const ListSkeleton();
      if (st.error != null && st.items.isEmpty) {
        return ErrorView(
          error: st.error!,
          onRetry: context.read<PlaylistsCubit>().load,
        );
      }
      return RefreshIndicator(
        onRefresh: context.read<PlaylistsCubit>().load,
        child: NotificationListener<ScrollNotification>(
          onNotification: (n) {
            if (n.metrics.pixels > n.metrics.maxScrollExtent - 300) {
              context.read<PlaylistsCubit>().loadMore();
            }
            return false;
          },
          child: ListView(
            children: [
              ListTile(
                leading: Container(
                  width: 52,
                  height: 52,
                  decoration: BoxDecoration(
                    color: Theme.of(context).colorScheme.primaryContainer,
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: const Icon(Icons.add_rounded),
                ),
                title: const Text(
                  'New playlist',
                  style: TextStyle(fontWeight: FontWeight.w700),
                ),
                onTap: () => _create(context),
              ),
              if (st.items.isEmpty)
                const Padding(
                  padding: EdgeInsets.all(32),
                  child: EmptyView(
                    title: 'No playlists yet',
                    body: 'Create one, then add songs from any track menu.',
                    icon: Icons.queue_music_rounded,
                  ),
                ),
              for (final p in st.items)
                ListTile(
                  leading: Cover(
                    id: p.id,
                    title: p.name,
                    url: p.coverUrl,
                    size: 52,
                    radius: 10,
                  ),
                  title: Text(
                    p.name,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontWeight: FontWeight.w700),
                  ),
                  subtitle: Text(
                    [
                      '${p.trackCount} ${p.trackCount == 1 ? 'song' : 'songs'}',
                      if (!p.isOwner) 'by ${p.ownerName ?? 'someone'}',
                      if (p.visibility == 'public') 'Public',
                    ].join(' · '),
                  ),
                  onTap: () => context.push('/playlist/${p.id}'),
                ),
            ],
          ),
        ),
      );
    },
  );
}
