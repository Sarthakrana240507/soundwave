import 'dart:convert';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:http/http.dart' as http;

class ApiService {
  ApiService({this.baseUrl = 'http://10.0.2.2:5001'});

  final String baseUrl;

  Future<Map<String, String>> _headers({bool jsonBody = false}) async {
    final headers = <String, String>{};
    if (jsonBody) headers['Content-Type'] = 'application/json';

    final user = FirebaseAuth.instance.currentUser;
    if (user != null) {
      headers['Authorization'] = 'Bearer ${await user.getIdToken()}';
    }

    return headers;
  }

  Future<void> syncUser({String? name}) async {
    final response = await http.post(
      Uri.parse('$baseUrl/api/auth/sync'),
      headers: await _headers(jsonBody: true),
      body: json.encode(name == null ? {} : {'name': name}),
    );

    if (response.statusCode != 200 && response.statusCode != 201) {
      throw Exception('Failed to sync user');
    }
  }

  Future<Map<String, dynamic>> getProfile() async {
    final response = await http.get(
      Uri.parse('$baseUrl/api/users/profile'),
      headers: await _headers(),
    );

    if (response.statusCode != 200) {
      throw Exception('Failed to load profile');
    }

    return Map<String, dynamic>.from(json.decode(response.body) as Map);
  }

  Future<List<Map<String, dynamic>>> getSongs() async {
    final response = await http.get(Uri.parse('$baseUrl/api/songs'));
    if (response.statusCode != 200) {
      throw Exception('Failed to load songs');
    }
    return _decodeList(response.body);
  }

  Future<List<Map<String, dynamic>>> searchSongs(String keyword) async {
    final uri = Uri.parse('$baseUrl/api/songs/search')
        .replace(queryParameters: {'keyword': keyword});
    final response = await http.get(uri);
    if (response.statusCode != 200) {
      throw Exception('Failed to search songs');
    }
    return _decodeList(response.body);
  }

  Future<void> recordPlay(String songId) async {
    await http.post(
      Uri.parse('$baseUrl/api/songs/$songId/play'),
      headers: await _headers(jsonBody: true),
      body: json.encode({'source': 'player', 'device': 'mobile'}),
    );
  }

  Future<List<Map<String, dynamic>>> getDownloads() async {
    final response = await http.get(
      Uri.parse('$baseUrl/api/downloads'),
      headers: await _headers(),
    );

    if (response.statusCode != 200) {
      throw Exception('Failed to load downloads');
    }

    return _decodeList(response.body);
  }

  Future<void> createDownload(Map<String, dynamic> song) async {
    final response = await http.post(
      Uri.parse('$baseUrl/api/downloads'),
      headers: await _headers(jsonBody: true),
      body: json.encode({
        'songId': song['_id'],
        'deviceId': 'soundwave-mobile',
        'deviceName': 'SoundWave Mobile',
        'platform': 'android',
        'localUri': song['url'],
      }),
    );

    if (response.statusCode != 201) {
      throw Exception('Failed to save download');
    }
  }

  Future<List<Map<String, dynamic>>> getNotifications() async {
    final response = await http.get(
      Uri.parse('$baseUrl/api/notifications'),
      headers: await _headers(),
    );

    if (response.statusCode != 200) {
      throw Exception('Failed to load notifications');
    }

    return _decodeList(response.body);
  }

  Future<void> registerFcmToken(String token,
      {String platform = 'android'}) async {
    final response = await http.post(
      Uri.parse('$baseUrl/api/users/fcm-token'),
      headers: await _headers(jsonBody: true),
      body: json.encode({'token': token, 'platform': platform}),
    );

    if (response.statusCode != 201) {
      throw Exception('Failed to register notification token');
    }
  }

  List<Map<String, dynamic>> _decodeList(String body) {
    final decoded = json.decode(body) as List<dynamic>;
    return decoded
        .map((item) => Map<String, dynamic>.from(item as Map))
        .toList();
  }
}
