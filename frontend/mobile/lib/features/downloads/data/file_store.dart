import 'dart:io';

import '../domain/downloads.dart';

/// Files live in the app's private storage: `<root>/<userId>/<songId>.part|.<ext>` plus `index.json`.
/// The index is written to a temp file and renamed, so a crash never leaves half a file where the index was.
class FileDownloadStore implements DownloadStore {
  FileDownloadStore(this._root);
  final Directory _root;

  // Ids come from our own API (ObjectIds), but never let one escape the user folder.
  static String _safe(String s) => s.replaceAll(RegExp(r'[^A-Za-z0-9_-]'), '_');
  Directory _dir(String userId) => Directory('${_root.path}/${_safe(userId)}');
  File _index(String userId) => File('${_dir(userId).path}/index.json');
  File _part(String userId, String songId) => File('${_dir(userId).path}/${_safe(songId)}.part');

  @override
  Future<String?> readIndex(String userId) async {
    final f = _index(userId);
    return await f.exists() ? f.readAsString() : null;
  }

  @override
  Future<void> writeIndex(String userId, String json) async {
    final dir = _dir(userId);
    if (!await dir.exists()) await dir.create(recursive: true);
    final tmp = File('${_index(userId).path}.tmp');
    await tmp.writeAsString(json, flush: true);
    await tmp.rename(_index(userId).path);
  }

  @override
  String partPath(String userId, String songId) {
    final d = _dir(userId);
    if (!d.existsSync()) d.createSync(recursive: true);
    return _part(userId, songId).path;
  }

  @override
  Future<int> partSize(String userId, String songId) async {
    final f = _part(userId, songId);
    return await f.exists() ? f.length() : 0;
  }

  @override
  Future<String> finalize(String userId, String songId, {required String extension}) async {
    final name = '${_safe(songId)}.${_safe(extension)}';
    await _part(userId, songId).rename('${_dir(userId).path}/$name');
    return name;
  }

  @override
  Future<String?> pathOf(String userId, String fileName) async {
    if (fileName.contains('/') || fileName.contains('\\') || fileName.contains('..')) return null; // names come from our own index; still never trust them as paths
    final f = File('${_dir(userId).path}/$fileName');
    return await f.exists() ? f.path : null;
  }

  @override
  Future<void> delete(String userId, String songId, {String? fileName}) async {
    final part = _part(userId, songId);
    if (await part.exists()) await part.delete();
    if (fileName != null) {
      final f = File('${_dir(userId).path}/$fileName');
      if (await f.exists()) await f.delete();
    }
  }

  @override
  Future<void> deleteAll(String userId) async {
    final d = _dir(userId);
    if (!await d.exists()) return;
    await for (final e in d.list()) {
      if (e is File && !e.path.endsWith('index.json')) await e.delete();
    }
  }
}
