import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/player_provider.dart';
import '../services/api_service.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({Key? key}) : super(key: key);

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  final ApiService _apiService = ApiService();
  late Future<List<Map<String, dynamic>>> _songsFuture;

  @override
  void initState() {
    super.initState();
    _songsFuture = _apiService.getSongs();
  }

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      child: RefreshIndicator(
        onRefresh: () async {
          setState(() {
            _songsFuture = _apiService.getSongs();
          });
          await _songsFuture;
        },
        child: FutureBuilder<List<Map<String, dynamic>>>(
          future: _songsFuture,
          builder: (context, snapshot) {
            if (snapshot.connectionState == ConnectionState.waiting) {
              return const Center(child: CircularProgressIndicator());
            }

            if (snapshot.hasError) {
              return ListView(
                padding: const EdgeInsets.all(24),
                children: [
                  const SizedBox(height: 120),
                  const Icon(Icons.cloud_off,
                      size: 72, color: Color(0xFF1DB954)),
                  const SizedBox(height: 20),
                  const Text('Unable to load songs',
                      textAlign: TextAlign.center,
                      style:
                          TextStyle(fontSize: 22, fontWeight: FontWeight.bold)),
                  const SizedBox(height: 8),
                  Text('${snapshot.error}',
                      textAlign: TextAlign.center,
                      style: TextStyle(color: Colors.grey[400])),
                ],
              );
            }

            final songs = snapshot.data ?? [];
            return ListView(
              padding: const EdgeInsets.all(16),
              children: [
                const SizedBox(height: 8),
                const Text('Good Evening',
                    style:
                        TextStyle(fontSize: 32, fontWeight: FontWeight.bold)),
                const SizedBox(height: 8),
                Text('Streaming from your SoundWave backend',
                    style: TextStyle(color: Colors.grey[400])),
                const SizedBox(height: 24),
                const Text('Trending Now',
                    style:
                        TextStyle(fontSize: 20, fontWeight: FontWeight.bold)),
                const SizedBox(height: 16),
                ...songs.asMap().entries.map((entry) {
                  final index = entry.key;
                  final song = entry.value;
                  return ListTile(
                    contentPadding: EdgeInsets.zero,
                    leading: ClipRRect(
                      borderRadius: BorderRadius.circular(6),
                      child: Image.network(
                        song['coverImage'] ??
                            'https://placehold.co/100x100/111827/ffffff?text=SW',
                        width: 54,
                        height: 54,
                        fit: BoxFit.cover,
                        errorBuilder: (_, __, ___) => Container(
                            width: 54, height: 54, color: Colors.grey[850]),
                      ),
                    ),
                    title: Text(song['title'] ?? 'Unknown title',
                        maxLines: 1, overflow: TextOverflow.ellipsis),
                    subtitle: Text(song['artist'] ?? 'Unknown artist',
                        maxLines: 1, overflow: TextOverflow.ellipsis),
                    trailing: const Icon(Icons.play_circle_fill,
                        color: Color(0xFF1DB954)),
                    onTap: () => context
                        .read<PlayerProvider>()
                        .setQueueAndPlay(songs, index),
                  );
                }),
              ],
            );
          },
        ),
      ),
    );
  }
}
