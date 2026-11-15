import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
import '../providers/player_provider.dart';
import '../services/api_service.dart';

class LibraryScreen extends StatefulWidget {
  const LibraryScreen({Key? key}) : super(key: key);

  @override
  State<LibraryScreen> createState() => _LibraryScreenState();
}

class _LibraryScreenState extends State<LibraryScreen> {
  final ApiService _apiService = ApiService();
  late Future<List<Map<String, dynamic>>> _downloadsFuture;

  @override
  void initState() {
    super.initState();
    _downloadsFuture = _apiService.getDownloads();
  }

  Future<void> _refresh() async {
    setState(() {
      _downloadsFuture = _apiService.getDownloads();
    });
    await _downloadsFuture;
    await context.read<AuthProvider>().syncProfile();
  }

  @override
  Widget build(BuildContext context) {
    final profile = context.watch<AuthProvider>().profile;
    final player = context.watch<PlayerProvider>();

    return SafeArea(
      child: RefreshIndicator(
        onRefresh: _refresh,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Row(
              children: [
                CircleAvatar(
                  radius: 28,
                  backgroundImage: profile?['avatar'] != null
                      ? NetworkImage(profile!['avatar'] as String)
                      : null,
                  child: profile?['avatar'] == null
                      ? const Icon(Icons.person)
                      : null,
                ),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        profile?['name'] ?? 'Your Library',
                        style: const TextStyle(
                            fontSize: 28, fontWeight: FontWeight.bold),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                      Text(
                        '${((profile?['totalListeningSeconds'] ?? 0) / 60).round()} listening minutes',
                        style: TextStyle(color: Colors.grey[400]),
                      ),
                    ],
                  ),
                ),
                IconButton(
                  onPressed: () => context.read<AuthProvider>().signOut(),
                  icon: const Icon(Icons.logout),
                ),
              ],
            ),
            const SizedBox(height: 28),
            const Text('Downloaded Songs',
                style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold)),
            const SizedBox(height: 12),
            FutureBuilder<List<Map<String, dynamic>>>(
              future: _downloadsFuture,
              builder: (context, snapshot) {
                if (snapshot.connectionState == ConnectionState.waiting) {
                  return const Padding(
                    padding: EdgeInsets.all(24),
                    child: Center(child: CircularProgressIndicator()),
                  );
                }

                if (snapshot.hasError) {
                  return _EmptyPanel(
                      message: 'Unable to load downloads: ${snapshot.error}');
                }

                final downloads = snapshot.data ?? [];
                if (downloads.isEmpty) {
                  return const _EmptyPanel(
                      message: 'Downloaded songs will appear here.');
                }

                return Column(
                  children: downloads.map((download) {
                    final song =
                        Map<String, dynamic>.from(download['song'] as Map);
                    return ListTile(
                      contentPadding: EdgeInsets.zero,
                      leading: _SongCover(song: song),
                      title: Text(song['title'] ?? 'Unknown title'),
                      subtitle: Text(download['deviceName'] ??
                          song['artist'] ??
                          'SoundWave Mobile'),
                      trailing: const Icon(Icons.download_done,
                          color: Color(0xFF1DB954)),
                      onTap: () => player.setQueueAndPlay([song], 0),
                    );
                  }).toList(),
                );
              },
            ),
            const SizedBox(height: 28),
            const Text('Current Queue',
                style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold)),
            const SizedBox(height: 12),
            if (player.queue.isEmpty)
              const _EmptyPanel(
                  message: 'Play a song to build your session queue.')
            else
              ...player.queue.asMap().entries.map((entry) {
                final index = entry.key;
                final song = entry.value;
                return ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: _SongCover(song: song),
                  title: Text(song['title'] ?? 'Unknown title'),
                  subtitle: Text(song['artist'] ?? 'Unknown artist'),
                  trailing: Icon(index == player.currentIndex
                      ? Icons.graphic_eq
                      : Icons.play_arrow),
                  onTap: () => player.setQueueAndPlay(player.queue, index),
                );
              }),
          ],
        ),
      ),
    );
  }
}

class _SongCover extends StatelessWidget {
  const _SongCover({required this.song});

  final Map<String, dynamic> song;

  @override
  Widget build(BuildContext context) {
    return ClipRRect(
      borderRadius: BorderRadius.circular(6),
      child: Image.network(
        song['coverImage'] ??
            'https://placehold.co/100x100/111827/ffffff?text=SW',
        width: 50,
        height: 50,
        fit: BoxFit.cover,
        errorBuilder: (_, __, ___) =>
            Container(width: 50, height: 50, color: Colors.grey[850]),
      ),
    );
  }
}

class _EmptyPanel extends StatelessWidget {
  const _EmptyPanel({required this.message});

  final String message;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: const Color(0xFF181818),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Text(message, style: TextStyle(color: Colors.grey[400])),
    );
  }
}
