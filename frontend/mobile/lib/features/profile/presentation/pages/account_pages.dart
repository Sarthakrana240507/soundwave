import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../../common/widgets/states.dart';
import '../../../../core/di/injection.dart';
import '../../../../core/error/app_exception.dart';
import '../../../../core/network/api_client.dart';
import '../../../authentication/presentation/bloc/auth_bloc.dart';

class PremiumPage extends StatefulWidget {
  const PremiumPage({super.key});
  @override
  State<PremiumPage> createState() => _PremiumPageState();
}

class _PremiumPageState extends State<PremiumPage> {
  late Future<List<Map<String, dynamic>>> _plans = _fetch();

  Future<List<Map<String, dynamic>>> _fetch() async =>
      ((await getIt<ApiClient>().get<List<dynamic>>('/subscriptions/plans')).data).cast<Map<String, dynamic>>();

  List<String> _perks(Map<String, dynamic> e) => [
        '${e['maxAudioQuality'] == 'high' ? 'High' : 'Standard'} audio quality',
        e['skipsPerHour'] == null ? 'Unlimited skips' : '${e['skipsPerHour']} skips per hour',
        e['showAds'] == true ? 'Includes ads' : 'Ad-free',
        e['offlineDownloads'] == true ? 'Offline downloads' : 'No offline downloads',
        e['exclusiveContent'] == true ? 'Premium-only tracks' : 'Standard catalogue',
        e['listeningRoomsHost'] == true ? 'Host listening rooms' : 'Join listening rooms',
      ];

  @override
  Widget build(BuildContext context) {
    final current = context.select((AuthBloc b) => b.state.user?.plan);
    final muted = Theme.of(context).colorScheme.onSurfaceVariant;
    return Scaffold(
      appBar: AppBar(title: const Text('Premium', style: TextStyle(fontWeight: FontWeight.w900))),
      body: FutureBuilder<List<Map<String, dynamic>>>(
        future: _plans,
        builder: (context, snap) {
          if (snap.connectionState != ConnectionState.done) return const ListSkeleton(rows: 4);
          if (snap.hasError) {
            return ErrorView(error: AppException.from(snap.error!), onRetry: () => setState(() => _plans = _fetch()));
          }
          return ListView(padding: const EdgeInsets.all(16), children: [
            Text('Better sound, no ads, and the full SoundWave experience.', style: TextStyle(color: muted)),
            const SizedBox(height: 12),
            for (final p in snap.data!)
              Card(
                margin: const EdgeInsets.symmetric(vertical: 6),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(18),
                  side: BorderSide(color: current == p['id'] ? Theme.of(context).colorScheme.primary : Colors.transparent, width: 2),
                ),
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Row(children: [
                      Text(p['label'] as String, style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w800)),
                      const Spacer(),
                      Text(
                        (p['priceMonthlyUsd'] as num) == 0 ? 'Free' : '\$${p['priceMonthlyUsd']}/mo',
                        style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 18),
                      ),
                    ]),
                    const SizedBox(height: 8),
                    for (final perk in _perks(p['entitlements'] as Map<String, dynamic>))
                      Padding(padding: const EdgeInsets.symmetric(vertical: 2), child: Text('✓  $perk', style: TextStyle(color: muted))),
                    const SizedBox(height: 10),
                    if (current == p['id'])
                      const OutlinedButton(onPressed: null, child: Text('Current plan'))
                    else if (p['id'] != 'free')
                      const FilledButton(onPressed: null, child: Text('Coming soon')),
                  ]),
                ),
              ),
            const SizedBox(height: 8),
            Text(
              "Payments aren't enabled in this environment. Plans change only after our payment provider confirms a purchase.",
              style: TextStyle(fontSize: 12, color: muted),
            ),
          ]);
        },
      ),
    );
  }
}
