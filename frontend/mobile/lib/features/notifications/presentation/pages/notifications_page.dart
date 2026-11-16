import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';

import '../../../../common/widgets/states.dart';
import '../../../social/domain/activity_text.dart';
import '../../domain/notifications.dart';
import '../bloc/notifications_cubit.dart';

class NotificationsPage extends StatefulWidget {
  const NotificationsPage({super.key});
  @override
  State<NotificationsPage> createState() => _NotificationsPageState();
}

class _NotificationsPageState extends State<NotificationsPage> {
  @override
  void initState() {
    super.initState();
    context.read<NotificationsCubit>().load();
  }

  IconData _icon(String type) => switch (type) {
        'follower' => Icons.person_add_alt_1_rounded,
        'collaboration' => Icons.group_rounded,
        'new_release' => Icons.new_releases_rounded,
        'recommendation' => Icons.auto_awesome_rounded,
        _ => Icons.notifications_rounded,
      };

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(
          title: const Text('Notifications', style: TextStyle(fontWeight: FontWeight.w900)),
          actions: [
            BlocBuilder<NotificationsCubit, NotificationsState>(
              buildWhen: (a, b) => a.unread != b.unread,
              builder: (context, s) => TextButton(onPressed: s.unread == 0 ? null : context.read<NotificationsCubit>().markAllRead, child: const Text('Mark all read')),
            ),
          ],
        ),
        body: BlocBuilder<NotificationsCubit, NotificationsState>(
          builder: (context, s) {
            if (s.loading) return const ListSkeleton();
            if (s.error != null && s.items.isEmpty) return ErrorView(error: s.error!, onRetry: context.read<NotificationsCubit>().load);
            if (s.items.isEmpty) return const EmptyView(title: "You're all caught up", body: 'New followers, invites and releases show up here.', icon: Icons.notifications_none_rounded);
            final scheme = Theme.of(context).colorScheme;
            return RefreshIndicator(
              onRefresh: context.read<NotificationsCubit>().load,
              child: NotificationListener<ScrollNotification>(
                onNotification: (n) {
                  if (n.metrics.pixels > n.metrics.maxScrollExtent - 300) context.read<NotificationsCubit>().loadMore();
                  return false;
                },
                child: ListView(children: [
                  for (final n in s.items)
                    ListTile(
                      tileColor: n.read ? null : scheme.primaryContainer.withValues(alpha: 0.25),
                      leading: CircleAvatar(child: Icon(_icon(n.type))),
                      title: Text(n.title, style: TextStyle(fontWeight: n.read ? FontWeight.w400 : FontWeight.w700)),
                      subtitle: Text([if ((n.body ?? '').isNotEmpty) n.body!, timeAgo(n.createdAt)].join(' · ')),
                      trailing: n.read ? null : Semantics(label: 'Unread', child: Icon(Icons.circle, size: 10, color: scheme.primary)),
                      onTap: () {
                        context.read<NotificationsCubit>().markRead(n.id);
                        final route = routeForNotification(n.type, n.data);
                        if (route != '/notifications') context.push(route);
                      },
                    ),
                ]),
              ),
            );
          },
        ),
      );
}
