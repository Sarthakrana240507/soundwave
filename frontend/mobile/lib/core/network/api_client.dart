import 'dart:async';

import 'package:dio/dio.dart';

import '../../config/env.dart';
import '../error/app_exception.dart';
import 'token_store.dart';

/// Decoded `{success, data, meta}` envelope.
class ApiResponse<T> {
  const ApiResponse(this.data, {this.nextCursor, this.limit});
  final T data;
  final String? nextCursor;
  final int? limit;
}

typedef SessionExpiredCallback = void Function();

/// Dio wrapper: bearer auth, envelope unwrapping, error mapping, and single-flight refresh-token rotation
/// (concurrent 401s share one refresh, so rotation never trips the server's reuse detection).
class ApiClient {
  ApiClient(this._tokens, {Dio? dio, Dio? refreshDio})
      : dio = dio ?? Dio(BaseOptions(baseUrl: Env.apiUrl, connectTimeout: const Duration(seconds: 10), receiveTimeout: const Duration(seconds: 20))),
        _refreshDio = refreshDio ?? Dio(BaseOptions(baseUrl: Env.apiUrl, connectTimeout: const Duration(seconds: 10), receiveTimeout: const Duration(seconds: 20))) {
    this.dio.interceptors.add(InterceptorsWrapper(onRequest: _onRequest, onError: _onError));
  }

  final Dio dio;
  final Dio _refreshDio; // no interceptors, so refresh can't recurse
  final TokenStore _tokens;
  Future<String?>? _refreshing;

  /// Called when the refresh token is rejected: the app should return to sign-in.
  SessionExpiredCallback? onSessionExpired;

  void _onRequest(RequestOptions o, RequestInterceptorHandler h) {
    final t = _tokens.accessToken;
    if (t != null && !o.headers.containsKey('Authorization')) o.headers['Authorization'] = 'Bearer $t';
    h.next(o);
  }

  Future<void> _onError(DioException e, ErrorInterceptorHandler h) async {
    final req = e.requestOptions;
    final isAuthCall = req.path.startsWith('/auth/');
    if (e.response?.statusCode == 401 && !isAuthCall && req.extra['retried'] != true) {
      final token = await refreshAccessToken();
      if (token != null) {
        req.extra['retried'] = true;
        req.headers['Authorization'] = 'Bearer $token';
        try {
          return h.resolve(await dio.fetch<dynamic>(req));
        } on DioException catch (err) {
          return h.next(err);
        }
      }
    }
    h.next(e);
  }

  Future<String?> refreshAccessToken() {
    return _refreshing ??= _doRefresh().whenComplete(() => _refreshing = null);
  }

  Future<String?> _doRefresh() async {
    final refresh = await _tokens.readRefreshToken();
    if (refresh == null) {
      onSessionExpired?.call();
      return null;
    }
    try {
      final r = await _refreshDio.post<dynamic>('/auth/refresh', data: {'refreshToken': refresh});
      final d = (r.data as Map)['data'] as Map;
      await _tokens.save(accessToken: d['accessToken'] as String, refreshToken: d['refreshToken'] as String?);
      return d['accessToken'] as String;
    } on DioException catch (e) {
      // A definitive rejection ends the session; a network blip keeps it so the user can retry.
      if (e.response?.statusCode == 401 || e.response?.statusCode == 403) {
        await _tokens.clear();
        onSessionExpired?.call();
      }
      return null;
    }
  }

  Future<ApiResponse<T>> request<T>(String method, String path, {Map<String, dynamic>? query, Object? body, Options? options}) async {
    try {
      final r = await dio.request<dynamic>(path, queryParameters: _clean(query), data: body, options: (options ?? Options()).copyWith(method: method));
      final env = r.data;
      if (env is! Map) throw const AppException('BAD_RESPONSE', 'Unexpected server response.');
      final meta = env['meta'] as Map?;
      return ApiResponse<T>(env['data'] as T, nextCursor: meta?['nextCursor'] as String?, limit: meta?['limit'] as int?);
    } catch (e) {
      throw AppException.from(e);
    }
  }

  Future<ApiResponse<T>> get<T>(String path, {Map<String, dynamic>? query}) => request<T>('GET', path, query: query);
  Future<ApiResponse<T>> post<T>(String path, {Object? body, Map<String, dynamic>? query}) => request<T>('POST', path, body: body, query: query);
  Future<ApiResponse<T>> patch<T>(String path, {Object? body}) => request<T>('PATCH', path, body: body);
  Future<ApiResponse<T>> put<T>(String path, {Object? body}) => request<T>('PUT', path, body: body);
  Future<ApiResponse<T>> delete<T>(String path, {Map<String, dynamic>? query}) => request<T>('DELETE', path, query: query);

  static Map<String, dynamic>? _clean(Map<String, dynamic>? q) => q == null ? null : {for (final e in q.entries) if (e.value != null) e.key: e.value};
}

/// Signed stream/download links come back as absolute URLs built from the SERVER's idea of its own public address. If that address
/// is wrong or unreachable from this device (a dev server saying "localhost" to an emulator, a proxy, a mis-set API_BASE_URL), the
/// link fails even though the API itself works. The signature covers the path and query, not the host, so we aim the link at the
/// API address this app is configured with.
Uri rebaseToApi(Uri link, {Uri? api}) {
  final base = api ?? Uri.parse(Env.apiBaseUrl);
  // Built explicitly: Uri.replace(port: null) means "keep the old port", which would carry the server's internal port over.
  return Uri(scheme: base.scheme, host: base.host, port: base.hasPort ? base.port : null, path: link.path, query: link.hasQuery ? link.query : null);
}
