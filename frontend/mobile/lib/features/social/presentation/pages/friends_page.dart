import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';

import '../../../../common/widgets/states.dart';
import '../../../../core/di/injection.dart';
import '../../../../core/error/app_exception.dart';
import '../../domain/activity_text.dart';
import '../../domain/social.dart';
import '../bloc/social_cubits.dart';

class FriendsPage extends StatelessWidget {
  const FriendsPage({super.key});
  @override
  Widget build(BuildContext context) => BlocProvider(create: (_) => FeedCubit(getIt<SocialRepository>())..load(), child: const FriendsView());
}

/// People you follow: what they've been up to, plus a way to find more people.
class FriendsView extends StatefulWidget {
  const FriendsView({super.key});
  @override
  State<FriendsView> createState() => _FriendsViewState();
}

class _FriendsViewState extends State<FriendsView> {
  final _q = TextEditingController();
  Timer? _debounce;
  List<PublicUser>? _people;
  bool _searching = false;
  Object? _searchError;

  @override
  void dispose() {
    _debounce?.cancel();
    _q.dispose();
    super.dispose();
  }

  void _onChanged(String v) {
    _debounce?.cancel();
    final term = v.trim();
    if (term.length < 2) return setState(() { _people = null; _searchError = null; _searching = false; });
    _debounce = Timer(const Duration(milliseconds: 300), () async {
      setState(() => _searching = true);
      try {
        final r = await getIt<SocialRepository>().searchUsers(term);
        if (mounted && _q.text.trim() == term) setState(() { _people = r; _searching = false; _searchError = null; });
      } catch (e) {
        if (mounted) setState(() { _searchError = AppException.from(e); _searching = false; });
      }
    });
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Friends', style: TextStyle(fontWeight: FontWeight.w900))),
        body: Column(children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
            child: TextField(controller: _q, onChanged: _onChanged, textInputAction: TextInputAction.search, decoration: const InputDecoration(prefixIcon: Icon(Icons.search_rounded), hintText: 'Find people')),
          ),
          if (_searching) const LinearProgressIndicator(minHeight: 2),
          Expanded(child: _q.text.trim().length >= 2 ? _results() : const _Feed()),
        ]),
      );

  Widget _results() {
    if (_searchError != null) return ErrorView(error: AppException.from(_searchError!), onRetry: () => _onChanged(_q.text));
    final people = _people;
    if (people == null) return const SizedBox.shrink();
    if (people.isEmpty) return const EmptyView(title: 'No people found', body: 'Try a different name or username.', icon: Icons.person_search_rounded);
    return ListView(children: [
      for (final p in people)
        ListTile(
          leading: Cover(id: p.id, title: p.displayName, url: p.avatarUrl, size: 44, round: true),
          title: Text(p.displayName, style: const TextStyle(fontWeight: FontWeight.w600)),
          subtitle: Text([if (p.username != null) '@${p.username}', if (p.followerCount != null) '${p.followerCount} followers'].join(' · ')),
          onTap: () => context.push('/user/${p.id}'),
        ),
    ]);
  }
}

class _Feed extends StatelessWidget {
  const _Feed();
  @override
  Widget build(BuildContext context) => BlocBuilder<FeedCubit, FeedState>(
        builder: (context, s) {
          if (s.loading) return const ListSkeleton();
          if (s.error != null && s.items.isEmpty) return ErrorView(error: s.error!, onRetry: context.read<FeedCubit>().load);
          if (s.items.isEmpty) {
            return const EmptyView(title: 'Nothing here yet', body: "Follow people to see what they're listening to. Search above to find friends.", icon: Icons.people_alt_outlined);
          }
          return RefreshIndicator(
            onRefresh: context.read<FeedCubit>().load,
            child: NotificationListener<ScrollNotification>(
              onNotification: (n) {
                if (n.metrics.pixels > n.metrics.maxScrollExtent - 300) context.read<FeedCubit>().loadMore();
                return false;
              },
              child: ListView(children: [for (final a in s.items) ActivityTile(item: a)]),
            ),
          );
        },
      );
}

class ActivityTile extends StatelessWidget {
  const ActivityTile({super.key, required this.item, this.showUser = true});
  final ActivityItem item;
  final bool showUser;

  @override
  Widget build(BuildContext context) {
    final muted = Theme.of(context).colorScheme.onSurfaceVariant;
    final route = routeForTarget(item.target);
    return ListTile(
      leading: showUser ? GestureDetector(onTap: () => context.push('/user/${item.user.id}'), child: Cover(id: item.user.id, title: item.user.displayName, url: item.user.avatarUrl, size: 44, round: true)) : null,
      title: Text.rich(TextSpan(children: [
        if (showUser) TextSpan(text: item.user.displayName, style: const TextStyle(fontWeight: FontWeight.w700)),
        TextSpan(text: '${showUser ? ' ' : ''}${describeActivity(item)}'),
      ])),
      subtitle: Text([if (item.target.subtitle != null) item.target.subtitle!, timeAgo(item.at)].join(' · '), style: TextStyle(color: muted)),
      onTap: route == null ? null : () => context.push(route),
    );
  }
}
