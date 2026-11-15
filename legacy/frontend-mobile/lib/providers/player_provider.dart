import 'package:flutter/foundation.dart';
import 'package:audioplayers/audioplayers.dart';
import '../services/api_service.dart';

class PlayerProvider extends ChangeNotifier {
  final AudioPlayer _audioPlayer = AudioPlayer();
  final ApiService _apiService = ApiService();

  bool _isPlaying = false;
  Duration _duration = Duration.zero;
  Duration _position = Duration.zero;

  List<Map<String, dynamic>> _queue = [];
  int _currentIndex = 0;

  bool get isPlaying => _isPlaying;
  Duration get duration => _duration;
  Duration get position => _position;
  List<Map<String, dynamic>> get queue => List.unmodifiable(_queue);
  int get currentIndex => _currentIndex;
  Map<String, dynamic>? get currentSong =>
      _queue.isNotEmpty ? _queue[_currentIndex] : null;

  PlayerProvider() {
    _audioPlayer.onPlayerStateChanged.listen((state) {
      _isPlaying = state == PlayerState.playing;
      notifyListeners();
    });

    _audioPlayer.onDurationChanged.listen((newDuration) {
      _duration = newDuration;
      notifyListeners();
    });

    _audioPlayer.onPositionChanged.listen((newPosition) {
      _position = newPosition;
      notifyListeners();
    });

    _audioPlayer.onPlayerComplete.listen((event) {
      nextSong();
    });
  }

  Future<void> playPause() async {
    if (currentSong == null) return;

    if (_isPlaying) {
      await _audioPlayer.pause();
    } else {
      await _audioPlayer.resume();
    }
  }

  Future<void> setQueueAndPlay(
      List<Map<String, dynamic>> newQueue, int index) async {
    _queue = newQueue;
    _currentIndex = index;
    notifyListeners();
    await _playCurrentSong();
  }

  Future<void> nextSong() async {
    if (_queue.isEmpty) return;
    _currentIndex = (_currentIndex + 1) % _queue.length;
    notifyListeners();
    await _playCurrentSong();
  }

  Future<void> prevSong() async {
    if (_queue.isEmpty) return;
    _currentIndex = _currentIndex == 0 ? _queue.length - 1 : _currentIndex - 1;
    notifyListeners();
    await _playCurrentSong();
  }

  Future<void> seek(Duration position) async {
    await _audioPlayer.seek(position);
  }

  Future<void> _playCurrentSong() async {
    if (currentSong == null) return;

    final String? url = currentSong!['audioUrl'] ?? currentSong!['url'];
    if (url == null || url.isEmpty) return;

    await _audioPlayer.play(UrlSource(url));
    final String? songId = currentSong!['_id'] ?? currentSong!['id'];
    if (songId != null) {
      _apiService.recordPlay(songId).catchError((_) {});
    }
  }

  @override
  void dispose() {
    _audioPlayer.dispose();
    super.dispose();
  }
}
