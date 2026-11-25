import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../../common/widgets/states.dart';
import '../../../../core/di/injection.dart';
import '../../../authentication/domain/auth.dart';
import '../../../authentication/presentation/bloc/auth_bloc.dart';
import '../../../billing/domain/billing.dart';
import '../../../billing/presentation/bloc/premium_cubit.dart';

class PremiumPage extends StatelessWidget {
  const PremiumPage({super.key});
  @override
  Widget build(BuildContext context) {
    final auth = context.read<AuthBloc>();
    return BlocProvider(
      create: (_) => PremiumCubit(
        getIt<BillingRepository>(),
        getIt<UrlOpener>(),
        // The plan changed on the server (payment confirmed, or subscription ended): re-read the account so the whole app agrees.
        onPlanChanged: (_) async {
          try {
            auth.add(AuthUserUpdated(await getIt<AuthRepository>().me()));
          } catch (_) {
            /* the next app start re-reads the account anyway */
          }
        },
      )..load(),
      child: const PremiumView(),
    );
  }
}

class PremiumView extends StatefulWidget {
  const PremiumView({super.key});
  @override
  State<PremiumView> createState() => _PremiumViewState();
}

class _PremiumViewState extends State<PremiumView> with WidgetsBindingObserver {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  /// Coming back from the browser after paying: the webhook has usually landed by now, so look again.
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) context.read<PremiumCubit>().refresh();
  }

  @override
  Widget build(BuildContext context) {
    final muted = Theme.of(context).colorScheme.onSurfaceVariant;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Premium', style: TextStyle(fontWeight: FontWeight.w900)),
      ),
      body: BlocConsumer<PremiumCubit, PremiumState>(
        listenWhen: (a, b) => a.noticeId != b.noticeId && b.notice != null,
        listener: (context, s) => showToast(context, s.notice!),
        builder: (context, s) {
          if (s.loading) return const ListSkeleton(rows: 4);
          if (s.error != null && s.plans.isEmpty) return ErrorView(error: s.error!, onRetry: context.read<PremiumCubit>().load);
          final me = s.me;
          final cubit = context.read<PremiumCubit>();
          return RefreshIndicator(
            onRefresh: cubit.load,
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                Text('Better sound, no ads, and the full SoundWave experience.', style: TextStyle(color: muted)),
                if (me?.demo == true)
                  Container(
                    margin: const EdgeInsets.only(top: 12),
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      border: Border.all(color: Theme.of(context).colorScheme.primary, width: 2),
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: const Text(
                      'Demo payments: purchases are simulated on a practice payment page. No real payment is made and no money moves.',
                      style: TextStyle(fontWeight: FontWeight.w600),
                    ),
                  ),
                if (me != null && me.hasBilling && me.currentPeriodEnd != null)
                  Padding(
                    padding: const EdgeInsets.only(top: 8),
                    child: Text(
                      '${me.status == 'past_due' ? 'Payment overdue · ' : ''}Renews or ends ${me.currentPeriodEnd!.toLocal().toString().split(' ').first}',
                      style: TextStyle(color: muted, fontSize: 12),
                    ),
                  ),
                const SizedBox(height: 12),
                for (final p in s.plans) _PlanCard(plan: p, me: me, busy: s.busy),
                const SizedBox(height: 8),
                Text(
                  "You'll pay on our payment provider's secure page in your browser. Your plan changes only after they confirm the payment, usually within seconds.",
                  style: TextStyle(fontSize: 12, color: muted),
                ),
              ],
            ),
          );
        },
      ),
    );
  }
}

class _PlanCard extends StatelessWidget {
  const _PlanCard({required this.plan, required this.me, required this.busy});
  final PlanInfo plan;
  final MySubscription? me;
  final String? busy;

  @override
  Widget build(BuildContext context) {
    final cubit = context.read<PremiumCubit>();
    final scheme = Theme.of(context).colorScheme;
    final muted = scheme.onSurfaceVariant;
    final current = me?.plan == plan.id;
    final canBuy = me?.checkoutPlans.contains(plan.id) ?? false;
    final subscribed = me?.hasBilling ?? false;
    final working = busy != null;

    Widget? action;
    if (current) {
      if (!subscribed) {
        action = const OutlinedButton(onPressed: null, child: Text('Current plan'));
      } else if (me!.manage == 'cancel') {
        // No billing portal (Razorpay): stopping renewal is an in-app action; the plan runs to the end of the paid period.
        final end = me!.currentPeriodEnd;
        action = me!.cancelsAtPeriodEnd
            ? OutlinedButton(onPressed: null, child: Text(end != null ? 'Ends ${end.toLocal().toString().split(' ').first}' : 'Renewal cancelled'))
            : OutlinedButton(
                onPressed: working ? null : () => _confirmCancel(context, cubit, end),
                child: Text(busy == 'cancel' ? 'Cancelling…' : 'Cancel subscription'),
              );
      } else {
        action = OutlinedButton(onPressed: working ? null : cubit.manageBilling, child: Text(busy == 'portal' ? 'Opening…' : 'Manage billing'));
      }
    } else if (!plan.isFree) {
      action = canBuy
          ? FilledButton(onPressed: working || subscribed ? null : () => cubit.subscribe(plan.id), child: Text(busy == plan.id ? 'Opening…' : 'Subscribe'))
          : const FilledButton(onPressed: null, child: Text('Not available yet'));
    }

    return Card(
      margin: const EdgeInsets.symmetric(vertical: 6),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(18),
        side: BorderSide(color: current ? scheme.primary : Colors.transparent, width: 2),
      ),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Text(plan.label, style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w800)),
                const Spacer(),
                Text(plan.priceLabel, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 18)),
              ],
            ),
            const SizedBox(height: 8),
            for (final perk in plan.entitlements.perks)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 2),
                child: Text('✓  $perk', style: TextStyle(color: muted)),
              ),
            if (action != null) ...[const SizedBox(height: 10), SizedBox(width: double.infinity, child: action)],
          ],
        ),
      ),
    );
  }
}

Future<void> _confirmCancel(BuildContext context, PremiumCubit cubit, DateTime? endsOn) async {
  final until = endsOn != null ? ' until ${endsOn.toLocal().toString().split(' ').first}' : ' until the end of the period you paid for';
  final yes = await showDialog<bool>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: const Text('Stop renewing?'),
      content: Text('You keep your plan$until. You will not be charged again.'),
      actions: [
        TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Keep plan')),
        FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Cancel subscription')),
      ],
    ),
  );
  if (yes == true) await cubit.cancelSubscription();
}
