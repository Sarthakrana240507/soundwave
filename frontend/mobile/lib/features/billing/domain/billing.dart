import 'package:equatable/equatable.dart';

/// The built-in practice payment page (demo mode). Matched by path so a real provider's URL can never be mistaken for it.
bool isDemoPaymentUrl(Uri url) => url.path.startsWith('/__demo/razorpay/pay/');

class PlanEntitlements extends Equatable {
  const PlanEntitlements({
    this.offlineDownloads = false,
    this.highQuality = false,
    this.skipsPerHour,
    this.showAds = true,
    this.exclusiveContent = false,
    this.hostRooms = false,
  });
  final bool offlineDownloads, highQuality, showAds, exclusiveContent, hostRooms;
  final int? skipsPerHour; // null = unlimited

  List<String> get perks => [
    '${highQuality ? 'High' : 'Standard'} audio quality',
    skipsPerHour == null ? 'Unlimited skips' : '$skipsPerHour skips per hour',
    showAds ? 'Includes ads' : 'Ad-free',
    offlineDownloads ? 'Offline downloads' : 'No offline downloads',
    exclusiveContent ? 'Premium-only tracks' : 'Standard catalogue',
    hostRooms ? 'Host listening rooms' : 'Join listening rooms',
  ];

  @override
  List<Object?> get props => [offlineDownloads, highQuality, showAds, exclusiveContent, hostRooms, skipsPerHour];
}

class PlanInfo extends Equatable {
  const PlanInfo({required this.id, required this.label, required this.priceMonthlyUsd, required this.entitlements, this.priceMonthly, this.currency = 'USD'});
  final String id;
  final String label;
  final num priceMonthlyUsd;

  /// The price to show, in [currency] (rupees when the server sells through Razorpay). Null from older servers: fall back to USD.
  final num? priceMonthly;
  final String currency;
  final PlanEntitlements entitlements;
  bool get isFree => id == 'free';

  /// A rupee or dollar price such as 119 rupees or 9.99 dollars per month; "Free" for the free plan.
  String get priceLabel {
    final amount = priceMonthly ?? priceMonthlyUsd;
    if (amount == 0) return 'Free';
    final text = amount == amount.roundToDouble() ? amount.toInt().toString() : amount.toStringAsFixed(2);
    final symbol = currency == 'INR' ? '₹' : r'$';
    return '$symbol$text/mo';
  }

  @override
  List<Object?> get props => [id, label, priceMonthlyUsd, priceMonthly, currency, entitlements];
}

class MySubscription extends Equatable {
  const MySubscription({
    required this.plan,
    this.checkoutPlans = const [],
    this.status,
    this.currentPeriodEnd,
    this.manage = 'portal',
    this.cancelsAtPeriodEnd = false,
    this.demo = false,
  });
  final String plan;

  /// Plans the server can actually sell right now. Empty when payments aren't configured.
  final List<String> checkoutPlans;
  final String? status;
  final DateTime? currentPeriodEnd;

  /// How a paid plan is managed: 'portal' = the provider's hosted billing page (Stripe); 'cancel' = an in-app cancel (Razorpay has no portal).
  final String manage;

  /// The customer already asked to stop renewal; the plan runs to [currentPeriodEnd].
  final bool cancelsAtPeriodEnd;

  /// The server is in DEMO payments mode: purchases are simulated, nothing real is charged.
  final bool demo;

  /// A paid subscription with the payment provider (as opposed to a free plan or an admin-granted one).
  bool get hasBilling => plan != 'free' && status != null;

  @override
  List<Object?> get props => [plan, checkoutPlans, status, currentPeriodEnd, manage, cancelsAtPeriodEnd, demo];
}

abstract class BillingRepository {
  Future<List<PlanInfo>> plans();
  Future<MySubscription> me();

  /// Hosted checkout page for [plan]. Throws AppException (PAYMENTS_NOT_CONFIGURED, ALREADY_SUBSCRIBED, …).
  Future<Uri> checkout(String plan);
  Future<Uri> portal();

  /// Stop renewal (Razorpay): the plan stays until the paid period ends.
  Future<void> cancel();
}

/// Opens a URL in the system browser (payment pages must not run inside the app).
abstract class UrlOpener {
  Future<bool> open(Uri url);
}
