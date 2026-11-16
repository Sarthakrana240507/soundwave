import 'package:equatable/equatable.dart';

class PlanEntitlements extends Equatable {
  const PlanEntitlements({this.offlineDownloads = false, this.highQuality = false, this.skipsPerHour, this.showAds = true, this.exclusiveContent = false, this.hostRooms = false});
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
  const PlanInfo({required this.id, required this.label, required this.priceMonthlyUsd, required this.entitlements});
  final String id;
  final String label;
  final num priceMonthlyUsd;
  final PlanEntitlements entitlements;
  bool get isFree => id == 'free';
  @override
  List<Object?> get props => [id, label, priceMonthlyUsd, entitlements];
}

class MySubscription extends Equatable {
  const MySubscription({required this.plan, this.checkoutPlans = const [], this.status, this.currentPeriodEnd});
  final String plan;
  /// Plans the server can actually sell right now. Empty when payments aren't configured.
  final List<String> checkoutPlans;
  final String? status;
  final DateTime? currentPeriodEnd;

  /// A paid subscription with the payment provider (as opposed to a free plan or an admin-granted one).
  bool get hasBilling => plan != 'free' && status != null;

  @override
  List<Object?> get props => [plan, checkoutPlans, status, currentPeriodEnd];
}

abstract class BillingRepository {
  Future<List<PlanInfo>> plans();
  Future<MySubscription> me();
  /// Hosted checkout page for [plan]. Throws AppException (PAYMENTS_NOT_CONFIGURED, ALREADY_SUBSCRIBED, …).
  Future<Uri> checkout(String plan);
  Future<Uri> portal();
}

/// Opens a URL in the system browser (payment pages must not run inside the app).
abstract class UrlOpener {
  Future<bool> open(Uri url);
}
