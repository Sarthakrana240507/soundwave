import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../../common/widgets/states.dart';
import '../../../../core/error/app_exception.dart';
import '../bloc/playlist_cubits.dart';

/// Name + visibility form shared by "new" and "rename". Returns the values or null when cancelled.
Future<({String name, String description, bool public})?> showPlaylistForm(
  BuildContext context, {
  required String title,
  String name = '',
  String description = '',
  bool public = false,
  required String confirmLabel,
  Future<String?> Function(String name, String description, bool public)?
  onSubmit,
}) => showDialog<({String name, String description, bool public})>(
  context: context,
  builder: (_) => _PlaylistForm(
    title: title,
    name: name,
    description: description,
    public: public,
    confirmLabel: confirmLabel,
    onSubmit: onSubmit,
  ),
);

class _PlaylistForm extends StatefulWidget {
  const _PlaylistForm({
    required this.title,
    required this.name,
    required this.description,
    required this.public,
    required this.confirmLabel,
    this.onSubmit,
  });
  final String title, name, description, confirmLabel;
  final bool public;
  final Future<String?> Function(String, String, bool)? onSubmit;
  @override
  State<_PlaylistForm> createState() => _PlaylistFormState();
}

class _PlaylistFormState extends State<_PlaylistForm> {
  late final _name = TextEditingController(text: widget.name);
  late final _desc = TextEditingController(text: widget.description);
  late bool _public = widget.public;
  String? _error;
  bool _busy = false;

  @override
  void dispose() {
    _name.dispose();
    _desc.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final name = _name.text.trim();
    if (name.isEmpty) {
      return setState(() => _error = 'Give your playlist a name.');
    }
    if (name.length > 100) {
      return setState(() => _error = 'Names can be up to 100 characters.');
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    final failure = await widget.onSubmit?.call(
      name,
      _desc.text.trim(),
      _public,
    );
    if (!mounted) return;
    if (failure != null) {
      return setState(() {
        _busy = false;
        _error = failure;
      });
    }
    Navigator.pop(context, (
      name: name,
      description: _desc.text.trim(),
      public: _public,
    ));
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(widget.title),
    content: SingleChildScrollView(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          TextField(
            controller: _name,
            autofocus: true,
            maxLength: 100,
            textCapitalization: TextCapitalization.sentences,
            decoration: const InputDecoration(labelText: 'Name'),
            onSubmitted: (_) => _submit(),
          ),
          TextField(
            controller: _desc,
            maxLength: 500,
            maxLines: 2,
            decoration: const InputDecoration(
              labelText: 'Description (optional)',
            ),
          ),
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            value: _public,
            onChanged: (v) => setState(() => _public = v),
            title: const Text('Public'),
            subtitle: const Text('Anyone can find and follow it'),
          ),
          if (_error != null)
            Align(
              alignment: Alignment.centerLeft,
              child: Text(
                _error!,
                style: TextStyle(color: Theme.of(context).colorScheme.error),
              ),
            ),
        ],
      ),
    ),
    actions: [
      TextButton(
        onPressed: _busy ? null : () => Navigator.pop(context),
        child: const Text('Cancel'),
      ),
      FilledButton(
        onPressed: _busy ? null : _submit,
        child: Text(_busy ? 'Saving…' : widget.confirmLabel),
      ),
    ],
  );
}

Future<bool> confirm(
  BuildContext context, {
  required String title,
  required String body,
  required String action,
}) async =>
    await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text(title),
        content: Text(body),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(c, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(c, true),
            child: Text(action),
          ),
        ],
      ),
    ) ??
    false;

/// Bottom sheet: pick one of the user's editable playlists (or create one) and add [songId].
Future<void> showAddToPlaylist(
  BuildContext context, {
  required String songId,
  required String songTitle,
}) async {
  final cubit = context.read<PlaylistsCubit>();
  final repo = cubit.repo;
  if (cubit.state.items.isEmpty) await cubit.load();
  if (!context.mounted) return;
  await showModalBottomSheet<void>(
    context: context,
    showDragHandle: true,
    isScrollControlled: true,
    builder: (sheet) => BlocProvider.value(
      value: cubit,
      child: BlocBuilder<PlaylistsCubit, PlaylistsState>(
        builder: (_, st) {
          final editable = st.items.where((p) => p.canEdit).toList();
          return SafeArea(
            child: ConstrainedBox(
              constraints: BoxConstraints(
                maxHeight: MediaQuery.sizeOf(sheet).height * 0.7,
              ),
              child: ListView(
                shrinkWrap: true,
                children: [
                  Padding(
                    padding: const EdgeInsets.fromLTRB(20, 0, 20, 8),
                    child: Text(
                      'Add "$songTitle" to',
                      style: Theme.of(sheet).textTheme.titleMedium?.copyWith(
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                  ),
                  ListTile(
                    leading: const Icon(Icons.add_rounded),
                    title: const Text('New playlist'),
                    onTap: () async {
                      final nav = Navigator.of(sheet);
                      final messenger = ScaffoldMessenger.of(context);
                      final created = await showPlaylistForm(
                        sheet,
                        title: 'New playlist',
                        confirmLabel: 'Create',
                        onSubmit: (n, d, p) async {
                          try {
                            final pl = await cubit.create(
                              n,
                              description: d,
                              public: p,
                            );
                            await repo.addSongs(pl.id, [songId]);
                            return null;
                          } catch (e) {
                            return AppException.from(e).message;
                          }
                        },
                      );
                      if (created != null) {
                        nav.pop();
                        messenger.showSnackBar(
                          SnackBar(content: Text('Added to "${created.name}"')),
                        );
                        cubit.load();
                      }
                    },
                  ),
                  for (final p in editable)
                    ListTile(
                      leading: Cover(
                        id: p.id,
                        title: p.name,
                        url: p.coverUrl,
                        size: 44,
                        radius: 8,
                      ),
                      title: Text(
                        p.name,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                      subtitle: Text('${p.trackCount} songs'),
                      onTap: () async {
                        final nav = Navigator.of(sheet);
                        final messenger = ScaffoldMessenger.of(context);
                        final errorColor = Theme.of(context).colorScheme.error;
                        try {
                          final w = await repo.addSongs(p.id, [songId]);
                          nav.pop();
                          messenger.showSnackBar(
                            SnackBar(
                              content: Text(
                                w.skippedDuplicates > 0
                                    ? 'Already in "${p.name}"'
                                    : 'Added to "${p.name}"',
                              ),
                            ),
                          );
                          cubit.load();
                        } catch (e) {
                          messenger.showSnackBar(
                            SnackBar(
                              content: Text(AppException.from(e).message),
                              backgroundColor: errorColor,
                            ),
                          );
                        }
                      },
                    ),
                ],
              ),
            ),
          );
        },
      ),
    ),
  );
}
