import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/player_provider.dart';
import '../services/api_service.dart';

class PlayerScreen extends StatelessWidget {
  const PlayerScreen({Key? key}) : super(key: key);

  Future<void> _downloadSong(
      BuildContext context, Map<String, dynamic> song) async {
    final messenger = ScaffoldMessenger.of(context);
    try {
      await ApiService().createDownload(song);
      messenger.showSnackBar(
          const SnackBar(content: Text('Song saved to downloads')));
    } catch (error) {
      messenger
          .showSnackBar(SnackBar(content: Text('Download failed: $error')));
    }
  }

  String _formatDuration(Duration duration) {
    String twoDigits(int n) => n.toString().padLeft(2, "0");
    String twoDigitMinutes = twoDigits(duration.inMinutes.remainder(60));
    String twoDigitSeconds = twoDigits(duration.inSeconds.remainder(60));
    return "$twoDigitMinutes:$twoDigitSeconds";
  }

  @override
  Widget build(BuildContext context) {
    final playerProvider = context.watch<PlayerProvider>();
    final song = playerProvider.currentSong;

    if (song == null) return const SizedBox.shrink();

    return Container(
      height: MediaQuery.of(context).size.height * 0.95,
      decoration: const BoxDecoration(
        color: Color(0xFF121212),
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 16),
      child: Column(
        children: [
          // Drag handle
          Container(
            width: 40,
            height: 4,
            decoration: BoxDecoration(
              color: Colors.grey[600],
              borderRadius: BorderRadius.circular(2),
            ),
          ),
          const SizedBox(height: 24),

          // Header
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              IconButton(
                icon: const Icon(Icons.keyboard_arrow_down, size: 30),
                onPressed: () => Navigator.pop(context),
              ),
              const Column(
                children: [
                  Text('PLAYING FROM PLAYLIST',
                      style: TextStyle(fontSize: 10, letterSpacing: 1.5)),
                  Text('Your Top Songs 2026',
                      style:
                          TextStyle(fontWeight: FontWeight.bold, fontSize: 12)),
                ],
              ),
              IconButton(
                icon: const Icon(Icons.more_vert),
                onPressed: () => _downloadSong(context, song),
              ),
            ],
          ),

          const Spacer(),

          // Album Art
          AspectRatio(
            aspectRatio: 1,
            child: ClipRRect(
              borderRadius: BorderRadius.circular(8),
              child: Image.network(
                song['coverImage'] ?? 'https://via.placeholder.com/300',
                fit: BoxFit.cover,
                errorBuilder: (context, error, stackTrace) =>
                    Container(color: Colors.grey),
              ),
            ),
          ),

          const Spacer(),

          // Song Info
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            crossAxisAlignment: CrossAxisAlignment.center,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      song['title'] ?? 'Unknown Title',
                      style: const TextStyle(
                          fontSize: 24, fontWeight: FontWeight.bold),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                    const SizedBox(height: 4),
                    Text(
                      song['artist'] ?? 'Unknown Artist',
                      style: TextStyle(fontSize: 16, color: Colors.grey[400]),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ],
                ),
              ),
              IconButton(
                icon: const Icon(Icons.download, size: 28),
                onPressed: () => _downloadSong(context, song),
              ),
            ],
          ),

          const SizedBox(height: 16),

          // Progress Bar
          SliderTheme(
            data: SliderThemeData(
              trackHeight: 4,
              thumbShape: const RoundSliderThumbShape(enabledThumbRadius: 6),
              overlayShape: const RoundSliderOverlayShape(overlayRadius: 14),
              activeTrackColor: Colors.white,
              inactiveTrackColor: Colors.grey[800],
              thumbColor: Colors.white,
            ),
            child: Slider(
              min: 0,
              max: playerProvider.duration.inMilliseconds.toDouble(),
              value: playerProvider.position.inMilliseconds
                  .toDouble()
                  .clamp(0, playerProvider.duration.inMilliseconds.toDouble()),
              onChanged: (value) {
                playerProvider.seek(Duration(milliseconds: value.toInt()));
              },
            ),
          ),

          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(_formatDuration(playerProvider.position),
                  style: TextStyle(color: Colors.grey[400], fontSize: 12)),
              Text(_formatDuration(playerProvider.duration),
                  style: TextStyle(color: Colors.grey[400], fontSize: 12)),
            ],
          ),

          // Controls
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceEvenly,
            children: [
              IconButton(
                icon: const Icon(Icons.shuffle, size: 28),
                color: Colors.grey[400],
                onPressed: () {},
              ),
              IconButton(
                icon: const Icon(Icons.skip_previous, size: 40),
                onPressed: () => playerProvider.prevSong(),
              ),
              Container(
                decoration: const BoxDecoration(
                  shape: BoxShape.circle,
                  color: Colors.white,
                ),
                child: IconButton(
                  icon: Icon(
                    playerProvider.isPlaying ? Icons.pause : Icons.play_arrow,
                    size: 40,
                    color: Colors.black,
                  ),
                  onPressed: () => playerProvider.playPause(),
                ),
              ),
              IconButton(
                icon: const Icon(Icons.skip_next, size: 40),
                onPressed: () => playerProvider.nextSong(),
              ),
              IconButton(
                icon: const Icon(Icons.repeat, size: 28),
                color: Colors.grey[400],
                onPressed: () {},
              ),
            ],
          ),
          const Spacer(),
        ],
      ),
    );
  }
}
