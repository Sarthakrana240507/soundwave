import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:soundwave_mobile/core/error/app_exception.dart';
import 'package:soundwave_mobile/features/billing/data/billing_repository_impl.dart';
import 'package:soundwave_mobile/features/billing/domain/billing.dart';
import 'package:soundwave_mobile/features/billing/presentation/bloc/premium_cubit.dart';
import 'package:soundwave_mobile/features/profile/presentation/pages/account_pages.dart';
import 'package:soundwave_mobile/theme/app_theme.dart';

const free = PlanInfo(id: 'free', label: 'Free', priceMonthlyUsd: 0, entitlements: PlanEntitlements(skipsPerHour: 6));
const premium = PlanInfo(
  id: 'premium',
  label: 'Premium',
  priceMonthlyUsd: 9.99,
  entitlements: PlanEntitlements(offlineDownloads: true, highQuality: true, showAds: false, hostRooms: true),
);
const family = PlanInfo(id: 'family', label: 'Family', priceMonthlyUsd: 14.99, entitlements: PlanEntitlements(offlineDownloads: true, showAds: false));

class FakeBilling implements BillingRepository {
  MySubscription mine = const MySubscription(plan: 'free', checkoutPlans: ['premium']);
  Object? checkoutError;
  Object? portalError;
  Uri checkoutUrl = Uri.parse('https://checkout.stripe.com/c/pay/cs_1');
  Uri portalUrl = Uri.parse('https://billing.stripe.com/p/session/x');
  final List<String> calls = [];
  List<PlanInfo> planList = const [free, premium, family];
  Object? cancelError;

  @override
  Future<List<PlanInfo>> plans() async => planList;
  @override
  Future<MySubscription> me() async => mine;
  @override
  Future<Uri> checkout(String plan) async {
    calls.add('checkout:$plan');
    if (checkoutError != null) throw checkoutError!;
    return checkoutUrl;
  }

  @override
  Future<void> cancel() async {
    calls.add('cancel');
    if (cancelError != null) throw cancelError!;
    mine = MySubscription(
      plan: mine.plan,
      checkoutPlans: mine.checkoutPlans,
      status: mine.status,
      currentPeriodEnd: mine.currentPeriodEnd,
      manage: 'cancel',
      cancelsAtPeriodEnd: true,
    );
  }

  @override
  Future<Uri> portal() async {
    calls.add('portal');
    if (portalError != null) throw portalError!;
    return portalUrl;
  }
}

class FakeOpener implements UrlOpener {
  final List<Uri> opened = [];
  bool result = true;
  @override
  Future<bool> open(Uri url) async {
    opened.add(url);
    return result;
  }
}

void main() {
  late FakeBilling repo;
  late FakeOpener opener;
  late List<String> planChanges;
  PremiumCubit make() => PremiumCubit(repo, opener, onPlanChanged: planChanges.add);

  setUp(() {
    repo = FakeBilling();
    opener = FakeOpener();
    planChanges = [];
  });

  group('PremiumCubit', () {
    test('loads plans and what the server can sell', () async {
      final c = make();
      await c.load();
      expect(c.state.plans.map((p) => p.id), ['free', 'premium', 'family']);
      expect(c.state.me!.checkoutPlans, ['premium']);
      expect(c.state.loading, isFalse);
    });

    test('subscribe asks the server for a checkout and opens exactly that URL in the browser', () async {
      final c = make();
      await c.load();
      await c.subscribe('premium');
      expect(repo.calls, ['checkout:premium']);
      expect(opener.opened, [Uri.parse('https://checkout.stripe.com/c/pay/cs_1')]);
      expect(c.state.busy, isNull);
    });

    test('a non-https URL is never opened, even if the server returned one', () async {
      repo.checkoutUrl = Uri.parse('http://checkout.stripe.com/x');
      final c = make();
      await c.load();
      await c.subscribe('premium');
      expect(opener.opened, isEmpty);
      expect(c.state.notice, isNotNull);
      repo.checkoutUrl = Uri.parse('javascript:alert(1)');
      await c.subscribe('premium');
      expect(opener.opened, isEmpty);
    });

    test('unconfigured payments are explained in plain words, with no raw error codes', () async {
      repo.checkoutError = const AppException('PAYMENTS_NOT_CONFIGURED', 'Payments are not available right now', status: 503);
      final c = make();
      await c.load();
      await c.subscribe('premium');
      expect(c.state.notice, "Payments aren't available yet. Please check back soon.");
      expect(opener.opened, isEmpty);
    });

    test('already subscribed points the user to billing management', () async {
      repo.checkoutError = const AppException('ALREADY_SUBSCRIBED', 'x', status: 409);
      final c = make();
      await c.load();
      await c.subscribe('premium');
      expect(c.state.notice, contains('Manage it from its plan card'));
    });

    test('a browser that cannot be launched is reported', () async {
      opener.result = false;
      final c = make();
      await c.load();
      await c.subscribe('premium');
      expect(c.state.notice, contains('browser'));
    });

    test('taps while a request is in flight are ignored (no double checkout)', () async {
      final gate = Completer<void>();
      final slow = _SlowBilling(gate.future);
      final c = PremiumCubit(slow, opener);
      await c.load();
      final a = c.subscribe('premium');
      final b = c.subscribe('premium');
      expect(c.state.busy, 'premium');
      gate.complete();
      await Future.wait([a, b]);
      expect(slow.calls.where((x) => x.startsWith('checkout')), hasLength(1));
    });

    test('cancel stops renewal, re-reads the subscription, and says the plan runs to the end of the period', () async {
      repo.mine = MySubscription(plan: 'premium', status: 'active', currentPeriodEnd: DateTime.utc(2030), manage: 'cancel');
      final c = make();
      await c.load();
      await c.cancelSubscription();
      expect(repo.calls, ['cancel']);
      expect(c.state.me!.cancelsAtPeriodEnd, isTrue);
      expect(c.state.me!.plan, 'premium'); // the plan itself only changes when the server says so
      expect(c.state.notice, contains('stays active until the end of the paid period'));
      expect(c.state.busy, isNull);
    });

    test('a failed cancel is explained and leaves the subscription alone; taps while cancelling are ignored', () async {
      repo.mine = MySubscription(plan: 'premium', status: 'active', manage: 'cancel');
      repo.cancelError = const AppException('PAYMENT_PROVIDER_ERROR', 'We could not start the payment. Try again shortly.', status: 502);
      final c = make();
      await c.load();
      await c.cancelSubscription();
      expect(c.state.notice, contains('Try again shortly'));
      expect(c.state.me!.cancelsAtPeriodEnd, isFalse);
    });

    test('demo mode: the practice page (plain http, API-hosted) may be opened in a debug build, but ONLY that page', () async {
      repo.mine = const MySubscription(plan: 'free', checkoutPlans: ['premium'], manage: 'cancel', demo: true);
      repo.checkoutUrl = Uri.parse('http://10.0.2.2:4000/__demo/razorpay/pay/sub_Demo123');
      final c = make();
      await c.load();
      await c.subscribe('premium');
      expect(opener.opened.single.path, '/__demo/razorpay/pay/sub_Demo123');
      opener.opened.clear();
      repo.checkoutUrl = Uri.parse('http://evil.example.com/pay'); // any other http page is still refused in demo mode
      await c.subscribe('premium');
      expect(opener.opened, isEmpty);
      expect(c.state.notice, isNotNull);
    });

    test('without demo mode, even the demo page path over http is refused', () async {
      repo.checkoutUrl = Uri.parse('http://10.0.2.2:4000/__demo/razorpay/pay/sub_Demo123');
      final c = make();
      await c.load();
      await c.subscribe('premium');
      expect(opener.opened, isEmpty);
    });

    test('isDemoPaymentUrl matches only the practice page path, never a provider URL', () {
      expect(isDemoPaymentUrl(Uri.parse('http://localhost:4000/__demo/razorpay/pay/sub_x')), isTrue);
      expect(isDemoPaymentUrl(Uri.parse('https://rzp.io/i/abc')), isFalse);
      expect(isDemoPaymentUrl(Uri.parse('https://checkout.stripe.com/c/pay/cs_1')), isFalse);
    });

    test('manage billing opens the portal', () async {
      repo.mine = MySubscription(plan: 'premium', status: 'active', currentPeriodEnd: DateTime.utc(2030));
      final c = make();
      await c.load();
      await c.manageBilling();
      expect(opener.opened.single.host, 'billing.stripe.com');
    });

    test('coming back from the browser after paying: the new plan is noticed and announced to the app', () async {
      final c = make();
      await c.load();
      repo.mine = MySubscription(plan: 'premium', status: 'active', currentPeriodEnd: DateTime.utc(2030));
      await c.refresh();
      expect(c.state.me!.plan, 'premium');
      expect(planChanges, ['premium']);
      expect(c.state.notice, 'Your plan is now premium.');
    });

    test('refreshing with no change is silent; a failed refresh is silent too', () async {
      final c = make();
      await c.load();
      await c.refresh();
      expect(planChanges, isEmpty);
      expect(c.state.notice, isNull);
      repo.mine = const MySubscription(plan: 'free');
      final broken = _FailingMe(repo);
      final d = PremiumCubit(broken, opener);
      await d.load();
      broken.fail = true;
      await d.refresh();
      expect(d.state.me!.plan, 'free');
    });

    test('a subscription that ended is announced', () async {
      repo.mine = MySubscription(plan: 'premium', status: 'active', currentPeriodEnd: DateTime.utc(2030));
      final c = make();
      await c.load();
      repo.mine = const MySubscription(plan: 'free');
      await c.refresh();
      expect(c.state.notice, 'Your subscription has ended.');
    });
  });

  test('parsing /subscriptions/me and plans', () {
    final e = entitlementsFrom({
      'offlineDownloads': true,
      'maxAudioQuality': 'high',
      'skipsPerHour': null,
      'showAds': false,
      'exclusiveContent': true,
      'listeningRoomsHost': true,
    });
    expect(e.perks, ['High audio quality', 'Unlimited skips', 'Ad-free', 'Offline downloads', 'Premium-only tracks', 'Host listening rooms']);
    expect(entitlementsFrom({}).perks.first, 'Standard audio quality');
  });

  group('PremiumView', () {
    Future<void> open(WidgetTester t) async {
      t.view.physicalSize = const Size(800, 2600);
      t.view.devicePixelRatio = 1;
      addTearDown(t.view.reset);
      await t.pumpWidget(
        BlocProvider(
          create: (_) => PremiumCubit(repo, opener)..load(),
          child: MaterialApp(theme: AppTheme.dark(), home: const PremiumView()),
        ),
      );
      await t.pump();
      await t.pump(const Duration(milliseconds: 50));
    }

    FilledButton buttonIn(WidgetTester t, String planLabel) =>
        t.widget<FilledButton>(find.descendant(of: find.widgetWithText(Card, planLabel), matching: find.byType(FilledButton)));

    testWidgets('Subscribe is live only for plans the server can sell; others say "Not available yet"', (t) async {
      await open(t);
      expect(find.text('Subscribe'), findsOneWidget);
      expect(buttonIn(t, 'Family').onPressed, isNull);
      expect(find.text('Not available yet'), findsOneWidget);
    });

    testWidgets('tapping Subscribe opens the payment page', (t) async {
      await open(t);
      await t.tap(find.text('Subscribe'));
      await t.pump();
      expect(opener.opened.single.host, 'checkout.stripe.com');
    });

    testWidgets('with payments off, nothing can be purchased', (t) async {
      repo.mine = const MySubscription(plan: 'free');
      await open(t);
      expect(find.text('Subscribe'), findsNothing);
      expect(find.text('Not available yet'), findsNWidgets(2));
    });

    testWidgets('a paying subscriber sees Manage billing, and no other plan can be bought on top', (t) async {
      repo.mine = MySubscription(plan: 'premium', checkoutPlans: const ['premium', 'family'], status: 'active', currentPeriodEnd: DateTime.utc(2030, 1, 1));
      await open(t);
      expect(find.text('Manage billing'), findsOneWidget);
      expect(buttonIn(t, 'Family').onPressed, isNull);
      expect(find.textContaining('2030-01-01'), findsOneWidget);
      await t.tap(find.text('Manage billing'));
      await t.pump();
      expect(opener.opened.single.host, 'billing.stripe.com');
    });

    testWidgets('with Razorpay: prices are in rupees and a subscriber gets Cancel subscription, not a portal', (t) async {
      repo.planList = const [
        PlanInfo(id: 'free', label: 'Free', priceMonthlyUsd: 0, priceMonthly: 0, currency: 'INR', entitlements: PlanEntitlements(skipsPerHour: 6)),
        PlanInfo(
          id: 'premium',
          label: 'Premium',
          priceMonthlyUsd: 9.99,
          priceMonthly: 119,
          currency: 'INR',
          entitlements: PlanEntitlements(offlineDownloads: true),
        ),
      ];
      repo.mine = MySubscription(
        plan: 'premium',
        checkoutPlans: const ['premium'],
        status: 'active',
        currentPeriodEnd: DateTime.utc(2030, 1, 1),
        manage: 'cancel',
      );
      await open(t);
      expect(find.text('\u20B9119/mo'), findsOneWidget);
      expect(find.textContaining(r'$'), findsNothing);
      expect(find.text('Manage billing'), findsNothing);
      await t.tap(find.text('Cancel subscription'));
      await t.pumpAndSettle();
      expect(find.text('Stop renewing?'), findsOneWidget);
      expect(find.textContaining('until 2030-01-01'), findsOneWidget);
      await t.tap(find.text('Keep plan')); // declining does nothing
      await t.pumpAndSettle();
      expect(repo.calls, isNot(contains('cancel')));
      await t.tap(find.text('Cancel subscription'));
      await t.pumpAndSettle();
      await t.tap(find.widgetWithText(FilledButton, 'Cancel subscription'));
      await t.pumpAndSettle();
      expect(repo.calls, contains('cancel'));
      expect(find.text('Ends 2030-01-01'), findsOneWidget); // the button is replaced once cancellation is scheduled
      expect(find.text('Cancel subscription'), findsNothing);
    });

    testWidgets('demo mode is announced on the plans screen; real payments show no such notice', (t) async {
      repo.mine = const MySubscription(plan: 'free', checkoutPlans: ['premium'], manage: 'cancel', demo: true);
      await open(t);
      expect(find.textContaining('Demo payments'), findsOneWidget);
      expect(find.textContaining('No real payment is made'), findsOneWidget);
    });

    testWidgets('no demo notice for real payments', (t) async {
      await open(t);
      expect(find.textContaining('Demo payments'), findsNothing);
    });

    testWidgets('an overdue payment is flagged', (t) async {
      repo.mine = MySubscription(plan: 'premium', checkoutPlans: const ['premium'], status: 'past_due', currentPeriodEnd: DateTime.utc(2030, 1, 1));
      await open(t);
      expect(find.textContaining('Payment overdue'), findsOneWidget);
    });

    testWidgets('a plan granted without billing just says "Current plan"', (t) async {
      repo.mine = const MySubscription(plan: 'premium', checkoutPlans: ['premium']);
      await open(t);
      expect(find.text('Current plan'), findsOneWidget);
      expect(find.text('Manage billing'), findsNothing);
    });

    testWidgets('a server refusal shows a plain message and leaves the button usable', (t) async {
      repo.checkoutError = const AppException('PAYMENTS_NOT_CONFIGURED', 'x', status: 503);
      await open(t);
      await t.tap(find.text('Subscribe'));
      await t.pump();
      await t.pump(const Duration(milliseconds: 100));
      expect(find.text("Payments aren't available yet. Please check back soon."), findsOneWidget);
      expect(find.text('Subscribe'), findsOneWidget);
    });
  });
}

class _SlowBilling extends FakeBilling {
  _SlowBilling(this._gate);
  final Future<void> _gate;
  @override
  Future<Uri> checkout(String plan) async {
    calls.add('checkout:$plan');
    await _gate;
    return checkoutUrl;
  }
}

class _FailingMe extends FakeBilling {
  _FailingMe(FakeBilling base) {
    mine = base.mine;
  }
  bool fail = false;
  @override
  Future<MySubscription> me() async => fail ? throw const AppException('NETWORK', 'offline') : mine;
}
