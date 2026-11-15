import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';

import '../../../../common/widgets/states.dart';
import '../../../../core/di/injection.dart';
import '../../../../core/utils/format.dart';
import '../../../authentication/presentation/bloc/auth_bloc.dart';
import '../../../music/domain/repositories.dart';
import '../../../player/domain/playback.dart';
import '../../../player/presentation/bloc/player_cubit.dart';
import '../../domain/rooms.dart';
import '../bloc/room_cubit.dart';

class RoomPage extends StatelessWidget {
  const RoomPage({super.key, required this.code});
  final String code;

  @override
  Widget build(BuildContext context) => BlocProvider(
        create: (_) => RoomCubit(gateway: getIt<RoomGateway>(), playback: getIt<PlaybackController>(), code: code, meId: context.read<AuthBloc>().state.user!.id)..start(),
        child: const RoomView(),
      );
}

/// Public so widget tests can mount it with a prepared [RoomCubit].
class RoomView extends StatelessWidget {
  const RoomView({super.key});

  /// Leaving is explicit: hosts are asked first because leaving hands the room to someone else (or closes it).
  Future<void> _leave(BuildContext context) async {
    final cubit = context.read<RoomCubit>();
    final router = GoRouter.of(context);
    if (cubit.isHost && cubit.state.phase == RoomPhase.live) {
      final go = await showDialog<bool>(
        context: context,
        builder: (d) => AlertDialog(
          title: const Text('Leave your room?'),
          content: const Text('Leaving passes hosting to the longest-present listener. If nobody else is here, the room closes.'),
          actions: [TextButton(onPressed: () => Navigator.pop(d, false), child: const Text('Stay')), FilledButton(onPressed: () => Navigator.pop(d, true), child: const Text('Leave'))],
        ),
      );
      if (go != true) return;
    }
    await cubit.leave();
    if (router.canPop()) {
      router.pop();
    } else {
      router.go('/rooms');
    }
  }

  @override
  Widget build(BuildContext context) => BlocConsumer<RoomCubit, RoomState>(
        listenWhen: (a, b) => a.noticeId != b.noticeId && b.notice != null,
        listener: (context, s) => showToast(context, s.notice!, error: true),
        builder: (context, st) {
          final snap = st.snapshot;
          return PopScope(
            canPop: false,
            onPopInvokedWithResult: (didPop, _) {
              if (!didPop) _leave(context);
            },
            child: Scaffold(
              appBar: AppBar(
                leading: IconButton(tooltip: 'Leave room', icon: const Icon(Icons.arrow_back_rounded), onPressed: () => _leave(context)),
                title: Text(snap?.name ?? 'Listening room', style: const TextStyle(fontWeight: FontWeight.w900)),
                actions: [
                  if (snap != null && context.read<RoomCubit>().isHost)
                    PopupMenuButton<String>(
                      tooltip: 'Room options',
                      onSelected: (_) => context.read<RoomCubit>().closeRoom(),
                      itemBuilder: (_) => const [PopupMenuItem(value: 'close', child: Text('End room for everyone'))],
                    ),
                ],
              ),
              body: switch (st.phase) {
                RoomPhase.joining => const Center(child: CircularProgressIndicator()),
                RoomPhase.failed => _Failure(code: st.errorCode, message: st.errorMessage, onBack: () => _leave(context)),
                RoomPhase.closed => EmptyView(title: 'The host ended this room', icon: Icons.headset_off_rounded, action: FilledButton(onPressed: () => _leave(context), child: const Text('Back to rooms'))),
                RoomPhase.live || RoomPhase.reconnecting => _Live(snap: snap!, reconnecting: st.phase == RoomPhase.reconnecting),
              },
            ),
          );
        },
      );
}

class _Failure extends StatelessWidget {
  const _Failure({required this.code, required this.message, required this.onBack});
  final String? code;
  final String? message;
  final VoidCallback onBack;
  @override
  Widget build(BuildContext context) {
    final (title, body) = switch (code) {
      'NOT_FOUND' => ('Room not found', 'Check the code and try again.'),
      'ROOM_CLOSED' => ('This room has ended', null),
      'ROOM_FULL' => ('This room is full', 'Ask the host to make space, or try again in a moment.'),
      _ => ("Couldn't join the room", message),
    };
    return EmptyView(title: title, body: body, icon: Icons.headset_off_rounded, action: FilledButton(onPressed: onBack, child: const Text('Back to rooms')));
  }
}

class _Live extends StatelessWidget {
  const _Live({required this.snap, required this.reconnecting});
  final RoomSnapshot snap;
  final bool reconnecting;

  @override
  Widget build(BuildContext context) {
    final cubit = context.read<RoomCubit>();
    final isHost = cubit.isHost;
    final me = cubit.meId;
    final muted = Theme.of(context).colorScheme.onSurfaceVariant;
    return ListView(padding: const EdgeInsets.only(bottom: 32), children: [
      if (reconnecting) Container(color: Theme.of(context).colorScheme.errorContainer, padding: const EdgeInsets.all(10), child: const Text('Connection lost. Reconnecting…', textAlign: TextAlign.center)),
      Padding(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
        child: Row(children: [
          Expanded(child: Text('Hosted by ${snap.hostName ?? 'someone'}', style: TextStyle(color: muted))),
          ActionChip(
            avatar: const Icon(Icons.copy_rounded, size: 16),
            label: Text(snap.code, style: const TextStyle(fontFamily: 'monospace', letterSpacing: 2, fontWeight: FontWeight.w700)),
            tooltip: 'Copy room code ${snap.code}',
            onPressed: () {
              Clipboard.setData(ClipboardData(text: snap.code));
              showToast(context, 'Room code copied');
            },
          ),
        ]),
      ),
      _NowPlaying(snap: snap, isHost: isHost),
      if (!isHost) Padding(padding: const EdgeInsets.symmetric(horizontal: 16), child: Text('The host controls playback. You can add songs to the queue.', textAlign: TextAlign.center, style: TextStyle(color: muted, fontSize: 12))),
      _SectionTitle('Up next', trailing: TextButton.icon(onPressed: () => _addSong(context), icon: const Icon(Icons.add_rounded), label: const Text('Add song'))),
      if (snap.queue.isEmpty)
        Padding(padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8), child: Text('The queue is empty. Add a song to get things going.', style: TextStyle(color: muted)))
      else
        for (final q in snap.queue)
          ListTile(
            leading: Cover(id: q.song?.id ?? 'x${q.index}', title: q.song?.title ?? '?', url: q.song?.coverUrl, size: 44, radius: 8),
            title: Text(q.song?.title ?? 'Unavailable song', maxLines: 1, overflow: TextOverflow.ellipsis),
            subtitle: Text(q.song?.artist ?? ''),
            trailing: (isHost || q.addedBy == me) ? IconButton(tooltip: 'Remove ${q.song?.title ?? 'song'} from queue', icon: const Icon(Icons.close_rounded), onPressed: () => cubit.removeFromQueue(q.index)) : null,
          ),
      _SectionTitle('Listening (${snap.online.length})'),
      Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16),
        child: Wrap(spacing: 8, runSpacing: 8, children: [
          for (final p in snap.participants)
            Opacity(
              opacity: p.online ? 1 : 0.45,
              child: Chip(
                avatar: CircleAvatar(child: Text(initials(p.displayName), style: const TextStyle(fontSize: 11))),
                label: Text(p.role == 'host' ? '${p.displayName} · host' : p.displayName),
              ),
            ),
        ]),
      ),
    ]);
  }

  Future<void> _addSong(BuildContext context) async {
    final cubit = context.read<RoomCubit>();
    await showModalBottomSheet<void>(context: context, isScrollControlled: true, showDragHandle: true, builder: (_) => _AddSongSheet(onPick: cubit.addSong));
  }
}

class _SectionTitle extends StatelessWidget {
  const _SectionTitle(this.text, {this.trailing});
  final String text;
  final Widget? trailing;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(16, 20, 8, 4),
        child: Row(children: [Expanded(child: Text(text, style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800))), ?trailing]),
      );
}

class _NowPlaying extends StatelessWidget {
  const _NowPlaying({required this.snap, required this.isHost});
  final RoomSnapshot snap;
  final bool isHost;

  @override
  Widget build(BuildContext context) {
    final cubit = context.read<RoomCubit>();
    final song = snap.playback.song;
    final muted = Theme.of(context).colorScheme.onSurfaceVariant;
    if (song == null) {
      return Padding(
        padding: const EdgeInsets.all(24),
        child: Column(children: [
          const Icon(Icons.headphones_rounded, size: 56),
          const SizedBox(height: 8),
          const Text('Nothing playing yet', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 18)),
          if (isHost && snap.queue.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 12), child: FilledButton.icon(onPressed: () => cubit.control(const RoomPlay()), icon: const Icon(Icons.play_arrow_rounded), label: const Text('Start the queue'))),
        ]),
      );
    }
    return BlocBuilder<PlayerCubit, PlayerSnapshot>(
      buildWhen: (a, b) => a.position != b.position || a.duration != b.duration,
      builder: (context, p) {
        final durMs = song.durationSec * 1000;
        final posMs = p.position.inMilliseconds.clamp(0, durMs == 0 ? 1 : durMs);
        return Padding(
          padding: const EdgeInsets.all(16),
          child: Column(children: [
            Cover(id: song.id, title: song.title, url: song.coverUrl, size: 200, radius: 20),
            const SizedBox(height: 14),
            Text(song.title, textAlign: TextAlign.center, maxLines: 2, overflow: TextOverflow.ellipsis, style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w900)),
            Text(song.artist ?? '', style: TextStyle(color: muted)),
            Slider(
              value: posMs.toDouble(),
              max: (durMs == 0 ? 1 : durMs).toDouble(),
              onChanged: isHost ? (v) {} : null, // listeners can't scrub; the host's drag is committed on release
              onChangeEnd: isHost ? (v) => cubit.control(RoomSeek(v.round())) : null,
              semanticFormatterCallback: (v) => '${fmtTime((v / 1000).round())} of ${fmtTime(song.durationSec)}',
            ),
            Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [Text(fmtTime(posMs ~/ 1000), style: TextStyle(color: muted, fontSize: 12)), Text(fmtTime(song.durationSec), style: TextStyle(color: muted, fontSize: 12))]),
            if (isHost)
              Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                IconButton.filled(
                  iconSize: 36,
                  tooltip: snap.playback.isPlaying ? 'Pause for everyone' : 'Play for everyone',
                  icon: Icon(snap.playback.isPlaying ? Icons.pause_rounded : Icons.play_arrow_rounded),
                  onPressed: () => cubit.control(snap.playback.isPlaying ? const RoomPause() : const RoomPlay()),
                ),
                const SizedBox(width: 12),
                IconButton(iconSize: 32, tooltip: 'Next song for everyone', icon: const Icon(Icons.skip_next_rounded), onPressed: () => cubit.control(const RoomNext())),
              ])
            else
              Padding(padding: const EdgeInsets.only(top: 8), child: Text(snap.playback.isPlaying ? 'Playing in sync' : 'Paused by the host', style: TextStyle(color: muted))),
          ]),
        );
      },
    );
  }
}

class _AddSongSheet extends StatefulWidget {
  const _AddSongSheet({required this.onPick});
  final Future<void> Function(String songId) onPick;
  @override
  State<_AddSongSheet> createState() => _AddSongSheetState();
}

class _AddSongSheetState extends State<_AddSongSheet> {
  final _q = TextEditingController();
  Timer? _debounce;
  List<dynamic>? _results;
  bool _loading = false;
  final _added = <String>{};

  @override
  void dispose() {
    _debounce?.cancel();
    _q.dispose();
    super.dispose();
  }

  void _onChanged(String v) {
    _debounce?.cancel();
    final term = v.trim();
    if (term.isEmpty) return setState(() => _results = null);
    _debounce = Timer(const Duration(milliseconds: 300), () async {
      setState(() => _loading = true);
      try {
        final page = await getIt<SearchRepository>().searchSongs(term, limit: 8);
        if (mounted && _q.text.trim() == term) setState(() { _results = page.items; _loading = false; });
      } catch (_) {
        if (mounted) setState(() { _results = const []; _loading = false; });
      }
    });
  }

  @override
  Widget build(BuildContext context) => Padding(
        padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
        child: ConstrainedBox(
          constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * 0.7),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Padding(padding: const EdgeInsets.fromLTRB(16, 0, 16, 8), child: TextField(controller: _q, autofocus: true, onChanged: _onChanged, decoration: const InputDecoration(prefixIcon: Icon(Icons.search_rounded), hintText: 'Search songs to add'))),
            if (_loading) const LinearProgressIndicator(minHeight: 2),
            Flexible(
              child: _results == null
                  ? const SizedBox(height: 120)
                  : _results!.isEmpty
                      ? const Padding(padding: EdgeInsets.all(24), child: Text('No songs found.'))
                      : ListView(shrinkWrap: true, children: [
                          for (final s in _results!)
                            ListTile(
                              title: Text(s.title as String, maxLines: 1, overflow: TextOverflow.ellipsis),
                              subtitle: Text(s.artistName as String),
                              trailing: Icon(_added.contains(s.id) ? Icons.check_rounded : Icons.add_rounded),
                              onTap: _added.contains(s.id)
                                  ? null
                                  : () async {
                                      setState(() => _added.add(s.id as String));
                                      await widget.onPick(s.id as String);
                                    },
                            ),
                        ]),
            ),
          ]),
        ),
      );
}
