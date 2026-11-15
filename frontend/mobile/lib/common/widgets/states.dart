import 'package:flutter/material.dart';

import '../../core/error/app_exception.dart';
import '../../theme/app_theme.dart';
import '../../core/utils/format.dart';

class Skeleton extends StatefulWidget {
  const Skeleton({super.key, this.width, this.height = 16, this.radius = 10});
  final double? width;
  final double height;
  final double radius;
  @override
  State<Skeleton> createState() => _SkeletonState();
}

class _SkeletonState extends State<Skeleton> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 1200))..repeat(reverse: true);
  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final base = Theme.of(context).colorScheme.surfaceContainerHighest;
    final reduce = MediaQuery.of(context).disableAnimations;
    return ExcludeSemantics(
      child: AnimatedBuilder(
        animation: _c,
        builder: (_, _) => Container(width: widget.width, height: widget.height, decoration: BoxDecoration(color: Color.lerp(base, Colors.white, reduce ? 0.04 : 0.02 + 0.06 * _c.value), borderRadius: BorderRadius.circular(widget.radius))),
      ),
    );
  }
}

class ListSkeleton extends StatelessWidget {
  const ListSkeleton({super.key, this.rows = 6});
  final int rows;
  @override
  Widget build(BuildContext context) => Column(
        children: List.generate(rows, (_) => const Padding(padding: EdgeInsets.symmetric(horizontal: 16, vertical: 8), child: Row(children: [Skeleton(width: 48, height: 48, radius: 10), SizedBox(width: 12), Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Skeleton(height: 14, width: 180), SizedBox(height: 8), Skeleton(height: 12, width: 110)]))]))),
      );
}

class ErrorView extends StatelessWidget {
  const ErrorView({super.key, required this.error, this.onRetry});
  final Object error;
  final VoidCallback? onRetry;
  @override
  Widget build(BuildContext context) {
    final msg = error is AppException ? (error as AppException).message : 'Something went wrong.';
    final offline = error is AppException && (error as AppException).isNetwork;
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(32),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Icon(offline ? Icons.wifi_off_rounded : Icons.error_outline_rounded, size: 40, color: Theme.of(context).colorScheme.error),
          const SizedBox(height: 12),
          Text("We couldn't load this", style: Theme.of(context).textTheme.titleMedium, textAlign: TextAlign.center),
          const SizedBox(height: 4),
          Text(msg, textAlign: TextAlign.center, style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant)),
          if (onRetry != null) ...[const SizedBox(height: 16), OutlinedButton(onPressed: onRetry, child: const Text('Try again'))],
        ]),
      ),
    );
  }
}

class EmptyView extends StatelessWidget {
  const EmptyView({super.key, required this.title, this.body, this.action, this.icon = Icons.music_note_rounded});
  final String title;
  final String? body;
  final Widget? action;
  final IconData icon;
  @override
  Widget build(BuildContext context) => Center(
        child: Padding(
          padding: const EdgeInsets.all(32),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Container(width: 56, height: 56, decoration: BoxDecoration(gradient: gradientFor(title), borderRadius: BorderRadius.circular(16)), child: Icon(icon, color: Colors.white)),
            const SizedBox(height: 16),
            Text(title, style: Theme.of(context).textTheme.titleMedium, textAlign: TextAlign.center),
            if (body != null) ...[const SizedBox(height: 6), Text(body!, textAlign: TextAlign.center, style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant))],
            if (action != null) ...[const SizedBox(height: 16), action!],
          ]),
        ),
      );
}

class Cover extends StatelessWidget {
  const Cover({super.key, required this.id, required this.title, this.url, this.size, this.round = false, this.radius = 12});
  final String id;
  final String title;
  final String? url;
  final double? size;
  final bool round;
  final double radius;

  @override
  Widget build(BuildContext context) {
    final r = round ? BorderRadius.circular(1000) : BorderRadius.circular(radius);
    final fallback = DecoratedBox(
      decoration: BoxDecoration(gradient: gradientFor(id), borderRadius: r),
      child: Center(child: Text(initials(title), style: TextStyle(color: Colors.white.withValues(alpha: 0.9), fontWeight: FontWeight.w800, fontSize: (size ?? 80) / 3))),
    );
    return ExcludeSemantics(
      child: SizedBox(
        width: size, height: size,
        child: url == null ? fallback : ClipRRect(borderRadius: r, child: _NetImage(url: url!, fallback: fallback)),
      ),
    );
  }
}

class _NetImage extends StatelessWidget {
  const _NetImage({required this.url, required this.fallback});
  final String url;
  final Widget fallback;
  @override
  Widget build(BuildContext context) => Image.network(url, fit: BoxFit.cover, errorBuilder: (_, _, _) => fallback, loadingBuilder: (_, child, p) => p == null ? child : fallback);
}

/// Shows [text] as a floating snack bar. One entry point keeps error/success feedback consistent.
void showToast(BuildContext context, String text, {bool error = false}) {
  final m = ScaffoldMessenger.of(context);
  m.hideCurrentSnackBar();
  m.showSnackBar(SnackBar(content: Text(text), backgroundColor: error ? Theme.of(context).colorScheme.error : null));
}

extension CountFmt on num {
  String get compact => fmtCount(this);
}
