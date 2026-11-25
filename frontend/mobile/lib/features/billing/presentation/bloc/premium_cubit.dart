import 'package:equatable/equatable.dart';
import 'package:flutter/foundation.dart' show kReleaseMode;
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../../core/error/app_exception.dart';
import '../../domain/billing.dart';

class PremiumState extends Equatable {
  const PremiumState({this.plans = const [], this.me, this.loading = true, this.error, this.busy, this.notice, this.noticeId = 0});
  final List<PlanInfo> plans;
  final MySubscription? me;
  final bool loading;
  final AppException? error;

  /// Plan id (or 'portal') whose request is in flight.
  final String? busy;
  final String? notice;
  final int noticeId;

  PremiumState copyWith({
    List<PlanInfo>? plans,
    MySubscription? me,
    bool? loading,
    AppException? error,
    bool clearError = false,
    String? busy,
    bool clearBusy = false,
  }) => PremiumState(
    plans: plans ?? this.plans,
    me: me ?? this.me,
    loading: loading ?? this.loading,
    error: clearError ? null : (error ?? this.error),
    busy: clearBusy ? null : (busy ?? this.busy),
    notice: notice,
    noticeId: noticeId,
  );

  PremiumState withNotice(String text) => PremiumState(plans: plans, me: me, loading: loading, error: error, busy: busy, notice: text, noticeId: noticeId + 1);

  @override
  List<Object?> get props => [plans, me, loading, error, busy, noticeId];
}

/// Plans screen. A purchase happens on the provider's page in the browser; the app only learns of it afterwards, from the
/// server (the plan changes when the signed webhook arrives). So returning to the app calls [refresh], and [onPlanChanged]
/// lets the rest of the app (e.g. the signed-in user) pick up the new plan.
class PremiumCubit extends Cubit<PremiumState> {
  PremiumCubit(this._repo, this._opener, {this.onPlanChanged}) : super(const PremiumState());
  final BillingRepository _repo;
  final UrlOpener _opener;
  final void Function(String plan)? onPlanChanged;

  Future<void> load() async {
    emit(state.copyWith(loading: state.plans.isEmpty, clearError: true));
    try {
      final r = await (_repo.plans(), _repo.me()).wait;
      emit(state.copyWith(plans: r.$1, me: r.$2, loading: false));
    } catch (e) {
      emit(state.copyWith(loading: false, error: AppException.from(e)));
    }
  }

  /// Quietly re-read the subscription (used when the app returns to the foreground after paying).
  Future<void> refresh() async {
    try {
      final before = state.me?.plan;
      final me = await _repo.me();
      emit(state.copyWith(me: me));
      if (before != null && me.plan != before) {
        onPlanChanged?.call(me.plan);
        emit(state.withNotice(me.plan == 'free' ? 'Your subscription has ended.' : 'Your plan is now ${me.plan}.'));
      }
    } catch (_) {
      /* next resume retries */
    }
  }

  Future<void> subscribe(String plan) => _go(plan, () => _repo.checkout(plan));
  Future<void> manageBilling() => _go('portal', _repo.portal);

  /// Stops renewal (providers without a billing portal). The plan itself is unchanged until the server says so.
  Future<void> cancelSubscription() async {
    if (state.busy != null) return;
    emit(state.copyWith(busy: 'cancel'));
    try {
      await _repo.cancel();
      emit(state.copyWith(me: await _repo.me()));
      emit(state.withNotice('Renewal cancelled. Your plan stays active until the end of the paid period.'));
    } catch (e) {
      emit(state.withNotice(AppException.from(e).message));
    } finally {
      emit(state.copyWith(clearBusy: true));
    }
  }

  Future<void> _go(String key, Future<Uri> Function() getUrl) async {
    if (state.busy != null) return;
    emit(state.copyWith(busy: key));
    try {
      final url = await getUrl();
      // Only ever open an https page; the server already restricts this to the provider's domain, this is the second lock.
      // Plain http is allowed for exactly one thing: the demo mode's practice page, and never in a release build.
      final demoPage = !kReleaseMode && state.me?.demo == true && url.scheme == 'http' && isDemoPaymentUrl(url);
      if (url.scheme != 'https' && !demoPage) throw const AppException('BAD_URL', 'The payment page could not be opened.');
      if (!await _opener.open(url)) throw const AppException('CANNOT_OPEN', "Couldn't open the browser to complete the payment.");
    } catch (e) {
      final err = AppException.from(e);
      emit(
        state.withNotice(switch (err.code) {
          'PAYMENTS_NOT_CONFIGURED' || 'PLAN_UNAVAILABLE' => "Payments aren't available yet. Please check back soon.",
          'ALREADY_SUBSCRIBED' => 'You already have a subscription. Manage it from its plan card.',
          _ => err.message,
        }),
      );
    } finally {
      emit(state.copyWith(clearBusy: true));
    }
  }
}
