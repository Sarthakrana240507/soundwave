import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';

import '../../../../common/widgets/states.dart';
import '../../../../core/di/injection.dart';
import '../bloc/social_cubits.dart';
import '../../domain/social.dart';
import 'friends_page.dart';

class ProfilePage extends StatelessWidget {
  const ProfilePage({super.key, required this.userId});
  final String userId;
  @override
  Widget build(BuildContext context) => BlocProvider(create: (_) => ProfileCubit(getIt<SocialRepository>(), userId)..load(), child: const ProfileView());
}

class ProfileView extends StatelessWidget {
  const ProfileView({super.key});

  @override
  Widget build(BuildContext context) => BlocConsumer<ProfileCubit, ProfileState>(
        listenWhen: (a, b) => a.noticeId != b.noticeId && b.notice != null,
        listener: (context, s) => showToast(context, s.notice!, error: true),
        builder: (context, s) {
          final p = s.profile;
          if (s.loading && p == null) return Scaffold(appBar: AppBar(), body: const ListSkeleton());
          if (p == null) return Scaffold(appBar: AppBar(), body: ErrorView(error: s.error!, onRetry: context.read<ProfileCubit>().load));
          final muted = Theme.of(context).colorScheme.onSurfaceVariant;
          return Scaffold(
            appBar: AppBar(),
            body: RefreshIndicator(
              onRefresh: context.read<ProfileCubit>().load,
              child: ListView(padding: const EdgeInsets.only(bottom: 32), children: [
                Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(children: [
                    Cover(id: p.user.id, title: p.user.displayName, url: p.user.avatarUrl, size: 96, round: true),
                    const SizedBox(height: 12),
                    Semantics(header: true, child: Text(p.user.displayName, style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w900))),
                    if (p.user.username != null) Text('@${p.user.username}', style: TextStyle(color: muted)),
                    if (!p.locked && (p.bio ?? '').isNotEmpty) Padding(padding: const EdgeInsets.only(top: 8), child: Text(p.bio!, textAlign: TextAlign.center)),
                    if (!p.locked) Padding(padding: const EdgeInsets.only(top: 8), child: Text('${p.followerCount} followers · ${p.followingCount} following', style: TextStyle(color: muted))),
                    const SizedBox(height: 12),
                    if (p.isSelf)
                      OutlinedButton(onPressed: () => context.push('/settings'), child: const Text('Edit profile'))
                    else
                      p.isFollowing
                          ? OutlinedButton.icon(onPressed: context.read<ProfileCubit>().toggleFollow, icon: const Icon(Icons.check_rounded), label: const Text('Following'))
                          : FilledButton.icon(onPressed: context.read<ProfileCubit>().toggleFollow, icon: const Icon(Icons.person_add_alt_1_rounded), label: Text(p.locked ? 'Follow to see more' : 'Follow')),
                  ]),
                ),
                if (p.locked)
                  const Padding(padding: EdgeInsets.all(24), child: EmptyView(title: 'This profile is private', body: 'Follow them to see their playlists and activity.', icon: Icons.lock_outline_rounded))
                else ...[
                  if (s.playlists.isNotEmpty) ...[
                    _Title('Public playlists'),
                    for (final pl in s.playlists)
                      ListTile(
                        leading: Cover(id: pl.id, title: pl.name, url: pl.coverUrl, size: 48, radius: 10),
                        title: Text(pl.name, maxLines: 1, overflow: TextOverflow.ellipsis),
                        subtitle: Text('${pl.trackCount} ${pl.trackCount == 1 ? 'song' : 'songs'}'),
                        onTap: () => context.push('/playlist/${pl.id}'),
                      ),
                  ],
                  _Title('Recent activity'),
                  if (s.activity.isEmpty)
                    Padding(padding: const EdgeInsets.symmetric(horizontal: 16), child: Text('Nothing to show yet.', style: TextStyle(color: muted)))
                  else
                    for (final a in s.activity) ActivityTile(item: a, showUser: false),
                ],
              ]),
            ),
          );
        },
      );
}

class _Title extends StatelessWidget {
  const _Title(this.text);
  final String text;
  @override
  Widget build(BuildContext context) => Padding(padding: const EdgeInsets.fromLTRB(16, 16, 16, 4), child: Text(text, style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800)));
}
