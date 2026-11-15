import 'package:dio/dio.dart';

/// One error type for everything the UI can show. Repositories throw it; BLoCs turn it into state.
class AppException implements Exception {
  const AppException(this.code, this.message, {this.status, this.details});

  final String code;
  final String message;
  final int? status;
  final Object? details;

  bool get isNetwork => code == 'NETWORK' || code == 'TIMEOUT';
  bool get isUnauthorized => status == 401;

  @override
  String toString() => 'AppException($code, $status): $message';

  factory AppException.from(Object error) {
    if (error is AppException) return error;
    if (error is DioException) {
      final data = error.response?.data;
      if (data is Map && data['error'] is Map) {
        final e = data['error'] as Map;
        return AppException(
          (e['code'] ?? 'ERROR').toString(),
          (e['message'] ?? 'Something went wrong').toString(),
          status: error.response?.statusCode,
          details: e['details'],
        );
      }
      switch (error.type) {
        case DioExceptionType.connectionTimeout:
        case DioExceptionType.sendTimeout:
        case DioExceptionType.receiveTimeout:
          return const AppException('TIMEOUT', 'The server took too long to respond.');
        case DioExceptionType.cancel:
          return const AppException('CANCELLED', 'Request cancelled.');
        default:
          return error.response == null
              ? const AppException('NETWORK', "Can't reach the server. Check your connection.")
              : AppException('HTTP_${error.response!.statusCode}', 'Unexpected server response.', status: error.response!.statusCode);
      }
    }
    return AppException('UNKNOWN', error.toString());
  }
}
