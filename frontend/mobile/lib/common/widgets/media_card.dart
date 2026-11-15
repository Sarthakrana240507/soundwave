import 'package:flutter/material.dart';

import 'states.dart';

class MediaCard extends StatelessWidget {
  const MediaCard({super.key, required this.id, required this.title, required this.onTap, this.subtitle, this.imageUrl, this.round = false, this.width = 148});
  final String id;
  final String title;
  final String? subtitle;
  final String? imageUrl;
  final bool round;
  final double width;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final muted = Theme.of(context).colorScheme.onSurfaceVariant;
    return Semantics(
      button: true,
      label: subtitle == null ? title : '$title, $subtitle',
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(16),
        child: Padding(
          padding: const EdgeInsets.all(6),
          child: SizedBox(
            width: width,
            child: Column(crossAxisAlignment: round ? CrossAxisAlignment.center : CrossAxisAlignment.start, children: [
              Cover(id: id, title: title, url: imageUrl, size: width, round: round),
              const SizedBox(height: 8),
              Text(title, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w600)),
              if (subtitle != null) Text(subtitle!, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: muted, fontSize: 13)),
            ]),
          ),
        ),
      ),
    );
  }
}

class Shelf extends StatelessWidget {
  const Shelf({super.key, required this.title, required this.children, this.trailing});
  final String title;
  final List<Widget> children;
  final Widget? trailing;
  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Padding(padding: const EdgeInsets.fromLTRB(16, 20, 16, 4), child: Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [Semantics(header: true, child: Text(title, style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w800))), ?trailing])),
        SizedBox(height: 210, child: ListView(scrollDirection: Axis.horizontal, padding: const EdgeInsets.symmetric(horizontal: 10), children: children)),
      ]);
}

class ShelfSkeleton extends StatelessWidget {
  const ShelfSkeleton({super.key});

  static Widget _card() => const Padding(
        padding: EdgeInsets.only(right: 12),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Skeleton(width: 140, height: 140, radius: 12),
          SizedBox(height: 10),
          Skeleton(width: 100, height: 14),
          SizedBox(height: 6),
          Skeleton(width: 70, height: 12),
        ]),
      );

  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        const Padding(padding: EdgeInsets.fromLTRB(16, 20, 16, 8), child: Skeleton(width: 140, height: 20)),
        SizedBox(
          height: 190,
          child: ListView(scrollDirection: Axis.horizontal, padding: const EdgeInsets.symmetric(horizontal: 16), physics: const NeverScrollableScrollPhysics(), children: List.generate(4, (_) => _card())),
        ),
      ]);
}
