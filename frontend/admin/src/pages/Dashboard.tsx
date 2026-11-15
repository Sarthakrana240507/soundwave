import { useState } from 'react';
import { useAnalytics, useArtistAnalytics } from '@/api/hooks';
import { ChartCard, Columns, RankedBars, SegmentedBar, SERIES, TimeLines } from '@/components/charts';
import { KPI, PageHeader, Tabs } from '@/components/data';
import { DataTable } from '@/components/data';
import { ErrorState, Skeleton } from '@/components/ui';
import { useAuth } from '@/auth/store';
import { fmtCount } from '@/lib/format';
import { fillDays } from '@/lib/series';

const RANGES = [{ value: '7', label: '7 days' }, { value: '30', label: '30 days' }, { value: '90', label: '90 days' }] as const;
const Loading = () => <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-24" />)}<Skeleton className="h-72 sm:col-span-2 lg:col-span-4" /></div>;

function AdminDashboard() {
  const [days, setDays] = useState('30');
  const q = useAnalytics(Number(days));
  const range = <Tabs label="Date range" value={days} onChange={setDays} options={[...RANGES]} />;
  if (q.isLoading) return <><PageHeader title="Dashboard" actions={range} /><Loading /></>;
  if (q.isError || !q.data) return <><PageHeader title="Dashboard" /><ErrorState error={q.error} onRetry={() => void q.refetch()} /></>;
  const a = q.data;
  const users = Object.values(a.totals.usersByStatus).reduce((n, v) => n + v, 0);
  const plays = a.playsPerDay.reduce((n, d) => n + d.plays, 0);
  const playsDaily = fillDays(a.playsPerDay, a.windowDays, (date) => ({ date, plays: 0, listeners: 0 }));
  const signupsDaily = fillDays(a.signupsPerDay, a.windowDays, (date) => ({ date, signups: 0 }));
  const plans = ['free', 'premium', 'family', 'student'].map((p) => ({ name: p, value: a.totals.activeUsersByPlan[p] ?? 0 }));
  return (
    <>
      <PageHeader title="Dashboard" subtitle={`Last ${a.windowDays} days · refreshes every minute`} actions={range} />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KPI label="Plays" value={fmtCount(plays)} hint={`Across the last ${a.windowDays} days`} />
        <KPI label="Active listeners (24h)" value={fmtCount(a.activeListeners24h)} />
        <KPI label="Users" value={fmtCount(users)} hint={`${a.totals.usersByStatus.active ?? 0} active · ${a.totals.usersByStatus.suspended ?? 0} suspended`} />
        <KPI label="Awaiting review" value={(a.moderation.pendingSongs + a.moderation.openReports)} tone={a.moderation.openReports > 0 ? 'warn' : undefined} hint={`${a.moderation.pendingSongs} songs · ${a.moderation.openReports} reports`} />
      </div>
      {a.system.failedJobs > 0 && <p role="alert" className="mb-4 rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-sm"><b>{a.system.failedJobs}</b> background job{a.system.failedJobs === 1 ? '' : 's'} failed permanently (email or push delivery). Check the logs.</p>}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="lg:col-span-2">
          <ChartCard title="Plays and listeners per day" subtitle="Counted plays (30s+ or completed) and distinct listeners" legend={[{ name: 'Plays', color: SERIES[0] }, { name: 'Listeners', color: SERIES[1] }]} table={{ head: ['Date', 'Plays', 'Listeners'], rows: playsDaily.map((d) => [d.date, d.plays, d.listeners]) }}>
            {a.playsPerDay.length ? <TimeLines data={playsDaily} series={[{ key: 'plays', name: 'Plays', color: SERIES[0] }, { key: 'listeners', name: 'Listeners', color: SERIES[1] }]} /> : <p className="py-16 text-center text-sm text-muted">No plays in this period yet.</p>}
          </ChartCard>
        </div>
        <ChartCard title="New sign-ups per day" table={{ head: ['Date', 'Sign-ups'], rows: signupsDaily.map((d) => [d.date, d.signups]) }}>
          {a.signupsPerDay.length ? <Columns data={signupsDaily} dataKey="signups" name="Sign-ups" /> : <p className="py-16 text-center text-sm text-muted">No sign-ups in this period.</p>}
        </ChartCard>
        <ChartCard title="Active users by plan" subtitle="Accounts in good standing" table={{ head: ['Plan', 'Users'], rows: plans.map((p) => [p.name, p.value]) }}><SegmentedBar parts={plans} /></ChartCard>
        <ChartCard title="Top songs" table={{ head: ['Song', 'Plays'], rows: a.topSongs.map((s) => [s.title, s.plays]) }}>{a.topSongs.length ? <RankedBars data={a.topSongs} labelKey="title" valueKey="plays" name="Plays" /> : <p className="py-10 text-center text-sm text-muted">Nothing played yet.</p>}</ChartCard>
        <ChartCard title="Top artists" table={{ head: ['Artist', 'Plays'], rows: a.topArtists.map((s) => [s.name, s.plays]) }}>{a.topArtists.length ? <RankedBars data={a.topArtists} labelKey="name" valueKey="plays" name="Plays" /> : <p className="py-10 text-center text-sm text-muted">Nothing played yet.</p>}</ChartCard>
      </div>
    </>
  );
}

function ArtistDashboard() {
  const [days, setDays] = useState('30');
  const q = useArtistAnalytics(Number(days));
  const range = <Tabs label="Date range" value={days} onChange={setDays} options={[...RANGES]} />;
  if (q.isLoading) return <><PageHeader title="Overview" actions={range} /><Loading /></>;
  if (q.isError || !q.data) return <><PageHeader title="Overview" /><ErrorState error={q.error} onRetry={() => void q.refetch()} /></>;
  const a = q.data;
  const playsDaily = fillDays(a.playsPerDay, a.windowDays, (date) => ({ date, plays: 0 }));
  return (
    <>
      <PageHeader title={a.artist.name} subtitle={`Last ${a.windowDays} days`} actions={range} />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KPI label="Plays" value={fmtCount(a.totalPlays)} /><KPI label="Unique listeners" value={fmtCount(a.uniqueListeners)} /><KPI label="Monthly listeners" value={fmtCount(a.artist.monthlyListeners)} hint="Updated by a periodic job" /><KPI label="Followers" value={fmtCount(a.artist.followerCount)} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="Plays per day" table={{ head: ['Date', 'Plays'], rows: playsDaily.map((d) => [d.date, d.plays]) }}>{a.playsPerDay.length ? <TimeLines data={playsDaily} series={[{ key: 'plays', name: 'Plays', color: SERIES[0] }]} /> : <p className="py-16 text-center text-sm text-muted">No plays yet. Once your songs are approved and played, they show up here.</p>}</ChartCard>
        <ChartCard title="Top songs" table={{ head: ['Song', 'Plays', 'Listeners'], rows: a.topSongs.map((s) => [s.title, s.plays, s.listeners]) }}>{a.topSongs.length ? <RankedBars data={a.topSongs} labelKey="title" valueKey="plays" name="Plays" /> : <p className="py-10 text-center text-sm text-muted">Nothing played yet.</p>}</ChartCard>
      </div>
      <h2 className="mb-3 mt-8 text-lg font-bold">Song performance</h2>
      <DataTable label="Song performance" rows={a.topSongs} columns={[{ key: 't', header: 'Song', cell: (s) => s.title }, { key: 'p', header: 'Plays', align: 'right', cell: (s) => s.plays }, { key: 'l', header: 'Listeners', align: 'right', cell: (s) => s.listeners }]} />
    </>
  );
}

export default function Dashboard() {
  return useAuth((s) => s.user)?.role === 'admin' ? <AdminDashboard /> : <ArtistDashboard />;
}
