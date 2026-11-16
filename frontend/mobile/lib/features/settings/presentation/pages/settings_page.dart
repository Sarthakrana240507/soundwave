import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../../../common/widgets/states.dart';
import '../../../../core/di/injection.dart';
import '../../../../core/error/app_exception.dart';
import '../../../authentication/presentation/bloc/auth_bloc.dart';
import '../../../notifications/domain/notifications.dart';
import '../../../playlist/presentation/widgets/playlist_dialogs.dart';
import '../../domain/account.dart';
import '../bloc/settings_cubit.dart';

const _pushKey = 'push.enabled';

class SettingsPage extends StatelessWidget {
  const SettingsPage({super.key});
  @override
  Widget build(BuildContext context) {
    final auth = context.read<AuthBloc>();
    return BlocProvider(
      create: (_) => SettingsCubit(getIt<AccountRepository>(), auth.state.user!, onUserChanged: (u) => auth.add(AuthUserUpdated(u))),
      child: const SettingsView(),
    );
  }
}

class SettingsView extends StatelessWidget {
  const SettingsView({super.key});

  Future<void> _editProfile(BuildContext context) async {
    final cubit = context.read<SettingsCubit>();
    final u = cubit.state.user;
    final name = TextEditingController(text: u.displayName);
    final username = TextEditingController(text: u.username ?? '');
    final bio = TextEditingController(text: u.bio ?? '');
    String? error;
    bool busy = false;
    await showDialog<void>(
      context: context,
      builder: (d) => StatefulBuilder(
        builder: (d, setState) => AlertDialog(
          title: const Text('Edit profile'),
          content: SingleChildScrollView(
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              TextField(controller: name, maxLength: 60, decoration: const InputDecoration(labelText: 'Name')),
              TextField(controller: username, maxLength: 30, autocorrect: false, decoration: const InputDecoration(labelText: 'Username', prefixText: '@', helperText: 'Lowercase letters, digits and underscores')),
              TextField(controller: bio, maxLength: 300, maxLines: 3, decoration: const InputDecoration(labelText: 'Bio')),
              if (error != null) Align(alignment: Alignment.centerLeft, child: Text(error!, style: TextStyle(color: Theme.of(d).colorScheme.error))),
            ]),
          ),
          actions: [
            TextButton(onPressed: busy ? null : () => Navigator.pop(d), child: const Text('Cancel')),
            FilledButton(
              onPressed: busy
                  ? null
                  : () async {
                      setState(() { busy = true; error = null; });
                      final err = await cubit.saveProfile(displayName: name.text, username: username.text.trim(), bio: bio.text.trim());
                      if (!d.mounted) return;
                      if (err == null) {
                        Navigator.pop(d);
                      } else {
                        setState(() { busy = false; error = err; });
                      }
                    },
              child: Text(busy ? 'Saving…' : 'Save'),
            ),
          ],
        ),
      ),
    );
    name.dispose();
    username.dispose();
    bio.dispose();
  }

  /// Stop pushes for this account on this device first (it needs the still-valid session), then sign out.
  Future<void> _signOut(BuildContext context) async {
    final auth = context.read<AuthBloc>();
    final push = getIt<PushService>();
    try {
      if (push.available) {
        await push.disable();
        await (await SharedPreferences.getInstance()).setBool(_pushKey, false);
      }
    } catch (_) {/* never block signing out */}
    auth.add(const AuthLogoutRequested());
  }

  Future<void> _delete(BuildContext context) async {
    final auth = context.read<AuthBloc>();
    final cubit = context.read<SettingsCubit>();
    if (!await confirm(context, title: 'Delete your account?', body: 'This permanently deletes your account and signs you out everywhere. Your playlists are kept anonymously. This cannot be undone.', action: 'Delete account')) return;
    if (await cubit.deleteAccount()) auth.add(const AuthSessionExpired()); // the server already revoked every session; just clear this device
  }

  @override
  Widget build(BuildContext context) => BlocConsumer<SettingsCubit, SettingsState>(
        listenWhen: (a, b) => a.noticeId != b.noticeId && b.notice != null,
        listener: (context, s) => showToast(context, s.notice!, error: s.noticeIsError),
        builder: (context, s) {
          final u = s.user;
          final cubit = context.read<SettingsCubit>();
          final muted = Theme.of(context).colorScheme.onSurfaceVariant;
          final p = u.prefs;
          return Scaffold(
            appBar: AppBar(title: const Text('Settings', style: TextStyle(fontWeight: FontWeight.w900))),
            body: ListView(children: [
              ListTile(
                leading: Cover(id: u.id, title: u.displayName, url: u.avatarUrl, size: 56, round: true),
                title: Text(u.displayName, style: const TextStyle(fontWeight: FontWeight.w800)),
                subtitle: Text([u.email, if (u.username != null) '@${u.username}'].join('\n')),
                isThreeLine: u.username != null,
                trailing: TextButton(onPressed: () => _editProfile(context), child: const Text('Edit')),
                onTap: () => context.push('/user/${u.id}'),
              ),
              ListTile(leading: const Icon(Icons.workspace_premium_rounded), title: Text(u.isPremium ? 'Your plan: ${u.plan}' : 'Free plan'), subtitle: Text(u.isPremium ? 'Manage your plan' : 'Upgrade for downloads, no ads and hosting rooms'), onTap: () => context.go('/premium')),
              const _Header('Privacy'),
              SwitchListTile(title: const Text('Private profile'), subtitle: const Text('Only people who follow you can see your playlists and activity'), value: u.privateProfile, onChanged: (v) => cubit.setPrivacy(privateProfile: v)),
              SwitchListTile(title: const Text('Hide my listening activity'), subtitle: const Text("Friends won't see what you play or like"), value: u.hideListeningActivity, onChanged: (v) => cubit.setPrivacy(hideListeningActivity: v)),
              const _Header('Notifications'),
              const _PushTile(),
              SwitchListTile(title: const Text('Push notifications'), subtitle: Text('Master switch for pushes to your devices', style: TextStyle(color: muted)), value: p.push, onChanged: (v) => cubit.setPrefs(p.copyWith(push: v))),
              SwitchListTile(title: const Text('Email'), value: p.email, onChanged: (v) => cubit.setPrefs(p.copyWith(email: v))),
              SwitchListTile(title: const Text('New followers'), value: p.follower, onChanged: (v) => cubit.setPrefs(p.copyWith(follower: v))),
              SwitchListTile(title: const Text('Invites and collaboration'), value: p.collaboration, onChanged: (v) => cubit.setPrefs(p.copyWith(collaboration: v))),
              SwitchListTile(title: const Text('New releases'), value: p.newRelease, onChanged: (v) => cubit.setPrefs(p.copyWith(newRelease: v))),
              SwitchListTile(title: const Text('Recommendations'), value: p.recommendation, onChanged: (v) => cubit.setPrefs(p.copyWith(recommendation: v))),
              const _Header('Account'),
              ListTile(leading: const Icon(Icons.logout_rounded), title: const Text('Sign out'), onTap: () => _signOut(context)),
              ListTile(
                leading: Icon(Icons.delete_forever_rounded, color: Theme.of(context).colorScheme.error),
                title: Text('Delete account', style: TextStyle(color: Theme.of(context).colorScheme.error)),
                enabled: !s.busy,
                onTap: () => _delete(context),
              ),
              const SizedBox(height: 32),
            ]),
          );
        },
      );
}

class _Header extends StatelessWidget {
  const _Header(this.text);
  final String text;
  @override
  Widget build(BuildContext context) => Padding(padding: const EdgeInsets.fromLTRB(16, 20, 16, 4), child: Text(text, style: Theme.of(context).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: Theme.of(context).colorScheme.primary)));
}

/// This device's push registration. Honest about why it can't be switched on (web, or no Firebase project in this build).
class _PushTile extends StatefulWidget {
  const _PushTile();
  @override
  State<_PushTile> createState() => _PushTileState();
}

class _PushTileState extends State<_PushTile> {
  bool _on = false;
  bool _busy = false;
  late final PushService _push = getIt<PushService>();

  @override
  void initState() {
    super.initState();
    SharedPreferences.getInstance().then((p) => mounted ? setState(() => _on = p.getBool(_pushKey) ?? false) : null);
  }

  Future<void> _toggle(bool want) async {
    setState(() => _busy = true);
    final messenger = ScaffoldMessenger.of(context);
    try {
      final prefs = await SharedPreferences.getInstance();
      if (want) {
        final ok = await _push.enable();
        if (!ok) messenger.showSnackBar(const SnackBar(content: Text('Notifications are blocked. Allow them for SoundWave in system settings.')));
        await prefs.setBool(_pushKey, ok);
        if (mounted) setState(() => _on = ok);
      } else {
        await _push.disable();
        await prefs.setBool(_pushKey, false);
        if (mounted) setState(() => _on = false);
      }
    } catch (e) {
      messenger.showSnackBar(SnackBar(content: Text(AppException.from(e).message)));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => SwitchListTile(
        title: const Text('Notifications on this device'),
        subtitle: Text(_push.available ? 'Get alerts even when the app is closed' : (_push.unavailableReason ?? 'Not available')),
        value: _on && _push.available,
        onChanged: _push.available && !_busy ? _toggle : null,
      );
}
