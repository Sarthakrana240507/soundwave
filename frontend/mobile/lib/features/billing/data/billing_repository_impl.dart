import 'package:url_launcher/url_launcher.dart';

import '../../../core/network/api_client.dart';
import '../domain/billing.dart';

class BillingRepositoryImpl implements BillingRepository {
  BillingRepositoryImpl(this._api);
  final ApiClient _api;

  @override
  Future<List<PlanInfo>> plans() async => [
    for (final p in (await _api.get<List<dynamic>>('/subscriptions/plans')).data)
      PlanInfo(
        id: (p as Map<String, dynamic>)['id'] as String,
        label: p['label'] as String,
        priceMonthlyUsd: p['priceMonthlyUsd'] as num,
        priceMonthly: p['priceMonthly'] as num?,
        currency: p['currency'] as String? ?? 'USD',
        entitlements: entitlementsFrom(p['entitlements'] as Map<String, dynamic>),
      ),
  ];

  @override
  Future<MySubscription> me() async {
    final d = (await _api.get<Map<String, dynamic>>('/subscriptions/me')).data;
    final sub = d['subscription'] as Map<String, dynamic>?;
    return MySubscription(
      plan: d['plan'] as String,
      checkoutPlans: ((d['checkoutPlans'] as List?) ?? const []).cast<String>(),
      status: sub?['status'] as String?,
      currentPeriodEnd: DateTime.tryParse(sub?['currentPeriodEnd'] as String? ?? ''),
      manage: (d['billing'] as Map<String, dynamic>?)?['manage'] as String? ?? 'portal',
      cancelsAtPeriodEnd: sub?['cancelsAtPeriodEnd'] as bool? ?? false,
      demo: (d['billing'] as Map<String, dynamic>?)?['demo'] as bool? ?? false,
    );
  }

  @override
  Future<void> cancel() async {
    await _api.post<Map<String, dynamic>>('/subscriptions/cancel', body: const {});
  }

  @override
  Future<Uri> checkout(String plan) async {
    final url = Uri.parse(((await _api.post<Map<String, dynamic>>('/subscriptions/checkout', body: {'plan': plan})).data)['url'] as String);
    // DEMO payments only: the practice payment page is served by the API itself, whose address the server may know as "localhost".
    // Aim it at the API address this app is configured with, as for stream links. Real (Razorpay/Stripe) links are never touched.
    return isDemoPaymentUrl(url) ? rebaseToApi(url) : url;
  }

  @override
  Future<Uri> portal() async => Uri.parse(((await _api.post<Map<String, dynamic>>('/subscriptions/portal', body: const {})).data)['url'] as String);
}

PlanEntitlements entitlementsFrom(Map<String, dynamic> e) => PlanEntitlements(
  offlineDownloads: e['offlineDownloads'] as bool? ?? false,
  highQuality: e['maxAudioQuality'] == 'high',
  skipsPerHour: (e['skipsPerHour'] as num?)?.toInt(),
  showAds: e['showAds'] as bool? ?? true,
  exclusiveContent: e['exclusiveContent'] as bool? ?? false,
  hostRooms: e['listeningRoomsHost'] as bool? ?? false,
);

class SystemUrlOpener implements UrlOpener {
  const SystemUrlOpener();
  @override
  Future<bool> open(Uri url) => launchUrl(url, mode: LaunchMode.externalApplication);
}
