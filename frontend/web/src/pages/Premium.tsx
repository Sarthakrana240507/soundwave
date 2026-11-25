import { qk, useMySub, usePlans } from '@/api/hooks';
import { ListSkeleton } from '@/components/cards';
import { Button, QueryBoundary, toast } from '@/components/ui';
import { send, toApiError } from '@/lib/api';
import { useState } from 'react';
import { cn } from '@/lib/cn';
import { formatPlanPrice } from '@/lib/format';
import { useQueryClient } from '@tanstack/react-query';

const perks = (e: { offlineDownloads: boolean; maxAudioQuality: string; skipsPerHour: number | null; showAds: boolean; exclusiveContent: boolean; listeningRoomsHost: boolean }) => [
  `${e.maxAudioQuality === 'high' ? 'High' : 'Standard'} audio quality`,
  e.skipsPerHour === null ? 'Unlimited skips' : `${e.skipsPerHour} skips per hour`,
  e.showAds ? 'Includes ads' : 'Ad-free',
  e.offlineDownloads ? 'Offline downloads (mobile)' : 'No offline downloads',
  e.exclusiveContent ? 'Premium-only tracks' : 'Standard catalogue',
  e.listeningRoomsHost ? 'Host listening rooms' : 'Join listening rooms',
];

/** Hosted payment pages live on the provider's domain; this asks our server for one and sends the browser there. */
async function goTo(path: string, body?: object) {
  const { data } = await send<{ url: string }>('post', path, body ?? {});
  window.location.assign(data.url);
}

export default function Premium() {
  const plans = usePlans();
  const mine = useMySub();
  const [busy, setBusy] = useState<string | null>(null);
  const qc = useQueryClient();
  const run = async (key: string, path: string, body?: object) => {
    setBusy(key);
    try { await goTo(path, body); } catch (e) {
      const err = toApiError(e);
      toast.error(err.code === 'PAYMENTS_NOT_CONFIGURED' || err.code === 'PLAN_UNAVAILABLE' ? "Payments aren't available yet. Please check back soon." : err.code === 'ALREADY_SUBSCRIBED' ? 'You already have a subscription — manage it from its plan card.' : err.message);
      setBusy(null);
    }
  };
  const canManage = mine.data?.subscription && mine.data.plan !== 'free';
  const manage = mine.data?.billing?.manage ?? 'portal';
  const endsOn = mine.data?.subscription?.currentPeriodEnd ? new Date(mine.data.subscription.currentPeriodEnd).toLocaleDateString() : null;
  // Razorpay has no customer portal, so stopping renewal is our own action. The plan keeps working until the paid period ends.
  const cancel = async () => {
    if (!window.confirm(`Stop renewing your plan? You keep it${endsOn ? ` until ${endsOn}` : ' until the end of the period you paid for'}.`)) return;
    setBusy('cancel');
    try {
      await send('post', '/subscriptions/cancel', {});
      toast.ok('Renewal cancelled. Your plan stays active until the end of the paid period.');
      await qc.invalidateQueries({ queryKey: qk.mySub });
    } catch (e) { toast.error(toApiError(e).message); } finally { setBusy(null); }
  };
  return (
    <div className="mx-auto max-w-screen-lg space-y-8 pt-2">
      <header className="space-y-2"><h1 className="text-4xl font-black tracking-tight">Go Premium</h1><p className="max-w-xl text-muted">Better sound, no ads, and the full SoundWave experience.</p></header>
      {mine.data?.billing?.demo && <p role="note" className="rounded-xl border-2 border-brand bg-surface px-4 py-3 text-sm font-semibold">Demo payments: purchases here are simulated on a practice payment page. No real payment is made and no money moves.</p>}
      {mine.data && <p role="status" className="rounded-xl bg-surface px-4 py-3 text-sm">Your plan: <b className="capitalize">{mine.data.plan}</b>{mine.data.subscription && <> · {mine.data.subscription.status}{mine.data.subscription.currentPeriodEnd && ` until ${new Date(mine.data.subscription.currentPeriodEnd).toLocaleDateString()}`}</>}</p>}
      <QueryBoundary q={plans} skeleton={<ListSkeleton n={3} />}>
        {(list) => (
          <div className="grid gap-4 md:grid-cols-4">
            {list.map((p) => {
              const current = mine.data?.plan === p.id;
              return (
                <section key={p.id} aria-label={p.label} className={cn('flex flex-col gap-4 rounded-3xl border bg-surface p-5', current ? 'border-brand' : 'border-line')}>
                  <div><h2 className="text-xl font-bold">{p.label}</h2><p className="text-3xl font-black">{p.priceMonthlyUsd === 0 ? 'Free' : formatPlanPrice(p)}{p.priceMonthlyUsd > 0 && <span className="text-sm font-medium text-muted"> /mo</span>}</p></div>
                  <ul className="flex-1 space-y-1.5 text-sm text-muted">{perks(p.entitlements).map((x) => <li key={x}>✓ {x}</li>)}</ul>
                  {current ? (canManage
                    ? manage === 'cancel'
                      ? (mine.data?.subscription?.cancelsAtPeriodEnd
                        ? <Button variant="secondary" disabled>{endsOn ? `Ends ${endsOn}` : 'Renewal cancelled'}</Button>
                        : <Button variant="secondary" disabled={busy !== null} onClick={() => void cancel()}>{busy === 'cancel' ? 'Cancelling…' : 'Cancel subscription'}</Button>)
                      : <Button variant="secondary" disabled={busy !== null} onClick={() => void run('portal', '/subscriptions/portal')}>{busy === 'portal' ? 'Opening…' : 'Manage billing'}</Button>
                    : <Button variant="secondary" disabled>Current plan</Button>)
                    : p.id === 'free' ? null
                    : mine.data?.checkoutPlans.includes(p.id) ? <Button disabled={busy !== null || !!canManage} title={canManage ? 'Manage your current subscription from its plan card' : undefined} onClick={() => void run(p.id, '/subscriptions/checkout', { plan: p.id })}>{busy === p.id ? 'Redirecting…' : 'Subscribe'}</Button>
                    : <Button disabled title="This plan can't be purchased yet">Not available yet</Button>}
                </section>
              );
            })}
          </div>
        )}
      </QueryBoundary>
      <p className="text-xs text-muted">You'll pay on our payment provider's secure page. Your plan changes only after the provider confirms the payment, which usually takes a few seconds.</p>
    </div>
  );
}
