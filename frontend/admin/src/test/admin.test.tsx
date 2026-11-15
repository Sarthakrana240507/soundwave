import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Analytics } from '@/api/types';

vi.mock('recharts', async () => {
  // jsdom has no layout engine; ResponsiveContainer would render nothing. Keep real chart components, give the container a size.
  const real = await vi.importActual<typeof import('recharts')>('recharts');
  return { ...real, ResponsiveContainer: ({ children }: { children: React.ReactElement }) => <div style={{ width: 600, height: 300 }}>{children}</div> };
});
vi.mock('@/lib/api', async (orig) => ({ ...(await orig<typeof import('@/lib/api')>()), get: vi.fn(), send: vi.fn(async () => ({ success: true, data: {} })), http: { post: vi.fn() } }));

import { RequireRole, RequireStaff } from '@/components/guards';
import { SegmentedBar, ChartCard, SERIES } from '@/components/charts';
import { DataTable, StatusBadge } from '@/components/data';
import Dashboard from '@/pages/Dashboard';
import { useAuth } from '@/auth/store';
import { get } from '@/lib/api';

const wrap = (ui: React.ReactNode, path = '/') => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter></QueryClientProvider>);
const user = (role: 'user' | 'artist' | 'admin') => ({ id: 'u1', email: 'x@y.z', displayName: 'Xena', role }) as never;

const analytics: Analytics = {
  windowDays: 30,
  totals: { usersByStatus: { active: 40, suspended: 2 }, songsByStatus: { approved: 10, pending: 3 }, activeUsersByPlan: { free: 30, premium: 8, family: 2, student: 0 } },
  activeListeners24h: 12, moderation: { openReports: 2, pendingSongs: 3 }, system: { failedJobs: 1 },
  playsPerDay: [{ date: '2026-11-01', plays: 5, listeners: 3 }, { date: '2026-11-02', plays: 9, listeners: 4 }],
  signupsPerDay: [{ date: '2026-11-01', signups: 2 }],
  topSongs: [{ id: 's1', title: 'Pulse', plays: 9 }], topArtists: [{ id: 'a1', name: 'Aurora Synth', plays: 14 }],
};

beforeEach(() => { vi.clearAllMocks(); useAuth.setState({ user: null, accessToken: null, ready: true }); });

describe('role guards', () => {
  const tree = <Routes><Route path="/login" element={<p>login</p>} /><Route element={<RequireStaff />}><Route path="/" element={<p>studio home</p>} /><Route element={<RequireRole role="admin" />}><Route path="/users" element={<p>users page</p>} /></Route></Route></Routes>;
  it('sends anonymous visitors to login', () => { wrap(tree); expect(screen.getByText('login')).toBeInTheDocument(); });
  it('shows "No access" to ordinary listeners instead of the studio', () => {
    useAuth.setState({ user: user('user') });
    wrap(tree);
    expect(screen.getByRole('heading', { name: 'No access' })).toBeInTheDocument();
    expect(screen.queryByText('studio home')).not.toBeInTheDocument();
  });
  it('lets artists in but keeps them out of admin-only routes', () => {
    useAuth.setState({ user: user('artist') });
    wrap(tree, '/users');
    expect(screen.queryByText('users page')).not.toBeInTheDocument();
    expect(screen.getByText('studio home')).toBeInTheDocument();
  });
  it('lets admins into admin routes', () => { useAuth.setState({ user: user('admin') }); wrap(tree, '/users'); expect(screen.getByText('users page')).toBeInTheDocument(); });
});

describe('admin dashboard', () => {
  it('renders KPIs from the API, flags failed jobs, and offers a table view of every chart', async () => {
    useAuth.setState({ user: user('admin') });
    vi.mocked(get).mockResolvedValue({ success: true, data: analytics } as never);
    wrap(<Dashboard />);
    expect(await screen.findByText('Active listeners (24h)')).toBeInTheDocument();
    expect(screen.getByText('14')).toBeInTheDocument(); // total plays 5+9
    expect(screen.getByRole('alert')).toHaveTextContent('1 background job failed');
    expect(vi.mocked(get)).toHaveBeenCalledWith('/admin/analytics', { days: 30 });

    const card = screen.getByRole('region', { name: 'Plays and listeners per day' });
    await userEvent.click(within(card).getByRole('button', { name: 'Show table' }));
    expect(within(card).getByRole('table')).toHaveTextContent('2026-11-02');
    expect(within(card).getByRole('table')).toHaveTextContent('9');
    expect(within(card).getByRole('list', { name: 'Legend' })).toHaveTextContent('Listeners'); // two series => legend present
  });

  it('refetches when the date range changes', async () => {
    useAuth.setState({ user: user('admin') });
    vi.mocked(get).mockResolvedValue({ success: true, data: analytics } as never);
    wrap(<Dashboard />);
    await screen.findByText('Active listeners (24h)');
    await userEvent.click(screen.getByRole('tab', { name: '7 days' }));
    await waitFor(() => expect(vi.mocked(get)).toHaveBeenCalledWith('/admin/analytics', { days: 7 }));
  });

  it('shows a retryable error state when the API fails', async () => {
    useAuth.setState({ user: user('admin') });
    vi.mocked(get).mockRejectedValue(new Error('boom'));
    wrap(<Dashboard />);
    expect(await screen.findByRole('alert')).toHaveTextContent('boom');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});

describe('chart components', () => {
  it('segmented bar lists every part with counts (the relief for low-contrast hues) and an accessible summary', () => {
    render(<SegmentedBar parts={[{ name: 'free', value: 30 }, { name: 'premium', value: 10 }, { name: 'student', value: 0 }]} />);
    expect(screen.getByRole('img')).toHaveAttribute('aria-label', 'free: 30 (75%), premium: 10 (25%), student: 0 (0%)');
    const legend = screen.getByRole('list', { name: 'Breakdown' });
    expect(within(legend).getAllByRole('listitem')).toHaveLength(3);
    expect(legend).toHaveTextContent('student');
  });
  it('segmented bar handles no data without dividing by zero', () => {
    render(<SegmentedBar parts={[{ name: 'free', value: 0 }]} />);
    expect(screen.getByText('No data yet.')).toBeInTheDocument();
  });
  it('shows a legend only for multi-series charts', () => {
    const table = { head: ['a'], rows: [[1]] };
    const { rerender } = render(<ChartCard title="One" table={table} legend={[{ name: 'Plays', color: SERIES[0] }]}><div /></ChartCard>);
    expect(screen.queryByRole('list', { name: 'Legend' })).not.toBeInTheDocument();
    rerender(<ChartCard title="Two" table={table} legend={[{ name: 'Plays', color: SERIES[0] }, { name: 'Listeners', color: SERIES[1] }]}><div /></ChartCard>);
    expect(screen.getByRole('list', { name: 'Legend' })).toBeInTheDocument();
  });
});

describe('data table', () => {
  const cols = [{ key: 'n', header: 'Name', cell: (r: { id: string; n: string }) => r.n }];
  it('covers loading, error, empty and loaded states', async () => {
    const onRetry = vi.fn();
    const { rerender } = render(<DataTable label="T" columns={cols} rows={[]} loading />);
    expect(document.querySelector('[aria-busy]')).toBeTruthy();
    rerender(<DataTable label="T" columns={cols} rows={[]} error={new Error('nope')} onRetry={onRetry} />);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalled();
    rerender(<DataTable label="T" columns={cols} rows={[]} />);
    expect(screen.getByText('Nothing here')).toBeInTheDocument();
    rerender(<DataTable label="T" columns={cols} rows={[{ id: '1', n: 'Row one' }]} hasMore onLoadMore={() => undefined} />);
    expect(screen.getByRole('table', { name: 'T' })).toHaveTextContent('Row one');
    expect(screen.getByRole('button', { name: 'Load more' })).toBeInTheDocument();
  });
  it('status badges say the status in words', () => { render(<StatusBadge status="past_due" />); expect(screen.getByText('past due')).toBeInTheDocument(); });
});
