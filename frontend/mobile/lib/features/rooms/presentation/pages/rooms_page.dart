import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import '../../../../common/widgets/states.dart';
import '../../../../core/di/injection.dart';
import '../../../../core/error/app_exception.dart';
import '../../domain/rooms.dart';

final _codePattern = RegExp(r'^[A-Z2-9]{6}$'); // same alphabet the server issues (no 0/O/1/I)

/// Listening rooms landing: join with a code, host your own (Premium), or return to a room you're in.
class RoomsPage extends StatefulWidget {
  const RoomsPage({super.key});
  @override
  State<RoomsPage> createState() => _RoomsPageState();
}

class _RoomsPageState extends State<RoomsPage> {
  final _code = TextEditingController();
  late Future<List<RoomBrief>> _mine = _load();
  String? _codeError;
  bool _creating = false;

  Future<List<RoomBrief>> _load() => getIt<RoomGateway>().mine();

  @override
  void dispose() {
    _code.dispose();
    super.dispose();
  }

  void _join() {
    final c = _code.text.trim().toUpperCase();
    if (!_codePattern.hasMatch(c)) return setState(() => _codeError = 'Room codes are 6 letters and numbers.');
    setState(() => _codeError = null);
    _code.clear();
    context.push('/room/$c').then((_) => setState(() => _mine = _load()));
  }

  Future<void> _create() async {
    final name = await _askName();
    if (name == null || !mounted) return;
    final router = GoRouter.of(context);
    final messenger = ScaffoldMessenger.of(context);
    setState(() => _creating = true);
    try {
      final room = await getIt<RoomGateway>().create(name);
      if (!mounted) return;
      router.push('/room/${room.code}').then((_) => mounted ? setState(() => _mine = _load()) : null);
    } catch (e) {
      final err = AppException.from(e);
      messenger.hideCurrentSnackBar();
      messenger.showSnackBar(err.code == 'PREMIUM_REQUIRED'
          ? SnackBar(content: const Text('Hosting a listening room is a Premium feature. Anyone can join one with a code.'), action: SnackBarAction(label: 'See plans', onPressed: () => router.go('/premium')))
          : SnackBar(content: Text(err.message)));
    } finally {
      if (mounted) setState(() => _creating = false);
    }
  }

  Future<String?> _askName() {
    final c = TextEditingController();
    return showDialog<String>(
      context: context,
      builder: (d) => AlertDialog(
        title: const Text('Start a listening room'),
        content: TextField(controller: c, autofocus: true, maxLength: 80, textCapitalization: TextCapitalization.sentences, decoration: const InputDecoration(labelText: 'Room name'), onSubmitted: (v) => v.trim().isEmpty ? null : Navigator.pop(d, v.trim())),
        actions: [TextButton(onPressed: () => Navigator.pop(d), child: const Text('Cancel')), FilledButton(onPressed: () => c.text.trim().isEmpty ? null : Navigator.pop(d, c.text.trim()), child: const Text('Start'))],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final muted = Theme.of(context).colorScheme.onSurfaceVariant;
    return Scaffold(
      appBar: AppBar(title: const Text('Listening rooms', style: TextStyle(fontWeight: FontWeight.w900))),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        Text('Listen in sync with friends. The host controls playback; everyone can add songs.', style: TextStyle(color: muted)),
        const SizedBox(height: 16),
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(
            child: TextField(
              controller: _code,
              textCapitalization: TextCapitalization.characters,
              maxLength: 6,
              decoration: InputDecoration(labelText: 'Room code', counterText: '', errorText: _codeError),
              onSubmitted: (_) => _join(),
            ),
          ),
          const SizedBox(width: 12),
          Padding(padding: const EdgeInsets.only(top: 4), child: FilledButton(onPressed: _join, child: const Text('Join'))),
        ]),
        const SizedBox(height: 16),
        OutlinedButton.icon(onPressed: _creating ? null : _create, icon: const Icon(Icons.add_rounded), label: Text(_creating ? 'Starting…' : 'Start a room')),
        const SizedBox(height: 24),
        Text('Your rooms', style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800)),
        FutureBuilder<List<RoomBrief>>(
          future: _mine,
          builder: (context, snap) {
            if (snap.connectionState != ConnectionState.done) return const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator()));
            if (snap.hasError) return ErrorView(error: AppException.from(snap.error!), onRetry: () => setState(() => _mine = _load()));
            final rooms = snap.data!;
            if (rooms.isEmpty) return Padding(padding: const EdgeInsets.symmetric(vertical: 24), child: Text("You're not in any room right now.", style: TextStyle(color: muted)));
            return Column(children: [
              for (final r in rooms)
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: const CircleAvatar(child: Icon(Icons.headphones_rounded)),
                  title: Text(r.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w700)),
                  subtitle: Text(r.isHost ? 'You are the host' : 'Code ${r.code}'),
                  trailing: Text(r.code, style: const TextStyle(fontFamily: 'monospace', letterSpacing: 2)),
                  onTap: () => context.push('/room/${r.code}').then((_) => mounted ? setState(() => _mine = _load()) : null),
                ),
            ]);
          },
        ),
      ]),
    );
  }
}
