String fmtTime(num seconds) {
  if (!seconds.isFinite || seconds < 0) return '0:00';
  final s = seconds.floor();
  return '${s ~/ 60}:${(s % 60).toString().padLeft(2, '0')}';
}

String fmtCount(num n) {
  if (n >= 1e9) return '${(n / 1e9).toStringAsFixed(1)}B';
  if (n >= 1e6) return '${(n / 1e6).toStringAsFixed(1)}M';
  if (n >= 1e3) return '${(n / 1e3).toStringAsFixed(n >= 1e4 ? 0 : 1)}K';
  return n.toInt().toString();
}

String fmtDuration(num seconds) {
  final m = (seconds / 60).round();
  return m >= 60 ? '${m ~/ 60} hr ${m % 60} min' : '$m min';
}

String timeAgo(DateTime then, {DateTime? now}) {
  final s = ((now ?? DateTime.now()).difference(then).inSeconds).clamp(1, 1 << 31);
  if (s >= 86400) return '${s ~/ 86400}d ago';
  if (s >= 3600) return '${s ~/ 3600}h ago';
  if (s >= 60) return '${s ~/ 60}m ago';
  return 'just now';
}

String initials(String name) => name.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).take(2).map((p) => p[0].toUpperCase()).join();
