import { useMySub, usePlans } from '@/api/hooks';
import { ListSkeleton } from '@/components/cards';
import { Button, QueryBoundary } from '@/components/ui';
import { cn } from '@/lib/cn';

const perks = (e: { offlineDownloads: boolean; maxAudioQuality: string; skipsPerHour: number | null; showAds: boolean; exclusiveContent: boolean; listeningRoomsHost: boolean }) => [
  `${e.maxAudioQuality === 'high' ? 'High' : 'Standard'} audio quality`,
  e.skipsPerHour === null ? 'Unlimited skips' : `${e.skipsPerHour} skips per hour`,
  e.showAds ? 'Includes ads' : 'Ad-free',
  e.offlineDownloads ? 'Offline downloads (mobile)' : 'No offline downloads',
  e.exclusiveContent ? 'Premium-only tracks' : 'Standard catalogue',
  e.listeningRoomsHost ? 'Host listening rooms' : 'Join listening rooms',
];

export default function Premium() {
  const plans = usePlans();
  const mine = useMySub();
  return (
    <div className="mx-auto max-w-screen-lg space-y-8 pt-2">
      <header className="space-y-2"><h1 className="text-4xl font-black tracking-tight">Go Premium</h1><p className="max-w-xl text-muted">Better sound, no ads, and the full SoundWave experience.</p></header>
      {mine.data && <p role="status" className="rounded-xl bg-surface px-4 py-3 text-sm">Your plan: <b className="capitalize">{mine.data.plan}</b>{mine.data.subscription && <> · {mine.data.subscription.status}{mine.data.subscription.currentPeriodEnd && ` until ${new Date(mine.data.subscription.currentPeriodEnd).toLocaleDateString()}`}</>}</p>}
      <QueryBoundary q={plans} skeleton={<ListSkeleton n={3} />}>
        {(list) => (
          <div className="grid gap-4 md:grid-cols-4">
            {list.map((p) => {
              const current = mine.data?.plan === p.id;
              return (
                <section key={p.id} aria-label={p.label} className={cn('flex flex-col gap-4 rounded-3xl border bg-surface p-5', current ? 'border-brand' : 'border-line')}>
                  <div><h2 className="text-xl font-bold">{p.label}</h2><p className="text-3xl font-black">{p.priceMonthlyUsd === 0 ? 'Free' : `$${p.priceMonthlyUsd}`}{p.priceMonthlyUsd > 0 && <span className="text-sm font-medium text-muted"> /mo</span>}</p></div>
                  <ul className="flex-1 space-y-1.5 text-sm text-muted">{perks(p.entitlements).map((x) => <li key={x}>✓ {x}</li>)}</ul>
                  {current ? <Button variant="secondary" disabled>Current plan</Button> : p.id === 'free' ? null : <Button disabled title="Checkout isn't connected yet">Coming soon</Button>}
                </section>
              );
            })}
          </div>
        )}
      </QueryBoundary>
      <p className="text-xs text-muted">Payments aren't enabled in this environment. Plans change only after our payment provider confirms a purchase.</p>
    </div>
  );
}
