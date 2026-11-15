
import { useState } from 'react';
import { useAction, useArtistProfile, useCursorList, send } from '@/api/hooks';
import type { AdminUser, AuditEntry, Report, SubscriptionRow } from '@/api/types';
import { Confirm, DataTable, PageHeader, SearchBox, StatusBadge, Tabs, useDebounced } from '@/components/data';
import { UploadForm } from '@/components/UploadForm';
import { Button, EmptyState, ErrorState, Field, Modal, Skeleton, toast } from '@/components/ui';
import { useAuth } from '@/auth/store';
import { toApiError } from '@/lib/api';
import { fmtDate, timeAgo } from '@/lib/format';

const err = (e: unknown) => toast.error(toApiError(e).message);

/* ---------------- Users ---------------- */
function GrantPlan({ user, onClose }: { user: AdminUser; onClose: () => void }) {
  const [plan, setPlan] = useState('premium'); const [days, setDays] = useState('30');
  const grant = useAction(() => send('post', `/admin/users/${user.id}/plan`, { plan, ...(plan !== 'free' && days ? { days: Number(days) } : {}) }), [['users'], ['subscriptions']]);
  return (
    <Modal open onClose={onClose} title={`Plan for ${user.displayName}`}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); grant.mutate(undefined, { onSuccess: () => { toast.ok('Plan updated'); onClose(); }, onError: err }); }}>
        <div className="space-y-1.5"><label htmlFor="plan" className="text-sm font-medium">Plan</label><select id="plan" value={plan} onChange={(e) => setPlan(e.target.value)} className="w-full rounded-xl border border-line bg-surface2 px-3.5 py-2.5">{['free', 'premium', 'family', 'student'].map((p) => <option key={p} value={p}>{p}</option>)}</select></div>
        {plan !== 'free' && <Field label="Duration (days)" type="number" min={1} max={3650} value={days} onChange={(e) => setDays(e.target.value)} hint="Leave empty for no end date." />}
        <p className="text-xs text-muted">Manual grants are for support and goodwill. Paying customers are updated automatically by the payment provider.</p>
        <Button type="submit" className="w-full" loading={grant.isPending}>Apply</Button>
      </form>
    </Modal>
  );
}

export function Users() {
  const me = useAuth((s) => s.user)!;
  const [term, setTerm] = useState(''); const q = useDebounced(term.trim());
  const [role, setRole] = useState<'all' | AdminUser['role']>('all');
  const [status, setStatus] = useState<'all' | 'active' | 'suspended'>('all');
  const list = useCursorList<AdminUser>(['users', q, role, status], '/admin/users', { limit: 25, ...(q ? { q } : {}), ...(role !== 'all' ? { role } : {}), ...(status !== 'all' ? { status } : {}) });
  const [plan, setPlan] = useState<AdminUser | null>(null);
  const [suspend, setSuspend] = useState<AdminUser | null>(null);
  const update = useAction(({ id, ...patch }: { id: string; status?: 'active' | 'suspended'; role?: AdminUser['role'] }) => send('patch', `/admin/users/${id}`, patch), [['users'], ['analytics']]);
  return (
    <>
      <PageHeader title="Users" subtitle="Suspending an account signs it out everywhere immediately." />
      <div className="mb-4 flex flex-wrap items-center gap-3"><SearchBox value={term} onChange={setTerm} placeholder="Name, email or username" label="Search users" />
        <Tabs label="Role" value={role} onChange={setRole} options={[{ value: 'all', label: 'Everyone' }, { value: 'user', label: 'Listeners' }, { value: 'artist', label: 'Artists' }, { value: 'admin', label: 'Admins' }]} />
        <Tabs label="Status" value={status} onChange={setStatus} options={[{ value: 'all', label: 'Any status' }, { value: 'active', label: 'Active' }, { value: 'suspended', label: 'Suspended' }]} /></div>
      <DataTable label="Users" loading={list.isLoading} error={list.isError ? list.error : undefined} onRetry={() => void list.refetch()} rows={list.items} hasMore={list.hasNextPage} loadingMore={list.isFetchingNextPage} onLoadMore={() => void list.fetchNextPage()} empty={<EmptyState title="No users match" />}
        columns={[
          { key: 'u', header: 'User', cell: (u) => <div><p className="font-semibold">{u.displayName}{u.id === me.id && <span className="ml-2 text-xs text-muted">(you)</span>}</p><p className="text-xs text-muted">{u.email}{!u.emailVerified && ' · unverified'}</p></div> },
          { key: 'r', header: 'Role', cell: (u) => u.id === me.id || u.status === 'deleted' ? <span className="capitalize">{u.role}</span> : (
            <select aria-label={`Role for ${u.displayName}`} value={u.role} onChange={(e) => update.mutate({ id: u.id, role: e.target.value as AdminUser['role'] }, { onSuccess: () => toast.ok('Role updated'), onError: err })} className="rounded-lg border border-line bg-surface2 px-2 py-1 text-sm"><option value="user">user</option><option value="artist">artist</option><option value="admin">admin</option></select>) },
          { key: 'p', header: 'Plan', cell: (u) => <span className="capitalize">{u.plan}</span> },
          { key: 's', header: 'Status', cell: (u) => <StatusBadge status={u.status} /> },
          { key: 'l', header: 'Last sign-in', cell: (u) => (u.lastLoginAt ? timeAgo(u.lastLoginAt) : 'Never') },
          { key: 'x', header: '', align: 'right', cell: (u) => u.id === me.id || u.status === 'deleted' ? null : <div className="flex justify-end gap-1.5"><Button size="sm" variant="ghost" onClick={() => setPlan(u)}>Plan</Button>{u.status === 'suspended' ? <Button size="sm" onClick={() => update.mutate({ id: u.id, status: 'active' }, { onSuccess: () => toast.ok('Account restored'), onError: err })}>Restore</Button> : <Button size="sm" variant="secondary" onClick={() => setSuspend(u)}>Suspend</Button>}</div> },
        ]} />
      {plan && <GrantPlan user={plan} onClose={() => setPlan(null)} />}
      <Confirm open={!!suspend} danger title="Suspend this account?" confirmLabel="Suspend" busy={update.isPending} onClose={() => setSuspend(null)} body={<>{suspend?.displayName} ({suspend?.email}) will be signed out of every device and blocked from signing in until restored.</>} onConfirm={() => suspend && update.mutate({ id: suspend.id, status: 'suspended' }, { onSuccess: () => { toast.ok('Account suspended'); setSuspend(null); }, onError: (e) => { err(e); setSuspend(null); } })} />
    </>
  );
}

/* ---------------- Reports ---------------- */
export function Reports() {
  const [status, setStatus] = useState<'open' | 'resolved' | 'dismissed'>('open');
  const list = useCursorList<Report>(['reports', status], '/admin/reports', { limit: 25, status });
  const [target, setTarget] = useState<Report | null>(null);
  const [note, setNote] = useState(''); const [takedown, setTakedown] = useState(false);
  const resolve = useAction(({ id, ...b }: { id: string; status: 'resolved' | 'dismissed'; resolution?: string; removeContent?: boolean }) => send('patch', `/admin/reports/${id}`, b), [['reports'], ['analytics'], ['songs']]);
  const close = () => { setTarget(null); setNote(''); setTakedown(false); };
  const submit = (s: 'resolved' | 'dismissed') => target && resolve.mutate({ id: target.id, status: s, ...(note ? { resolution: note } : {}), ...(s === 'resolved' && takedown ? { removeContent: true } : {}) }, { onSuccess: () => { toast.ok(s === 'resolved' ? 'Report resolved' : 'Report dismissed'); close(); }, onError: err });
  return (
    <>
      <PageHeader title="Reports" subtitle="User reports about songs, playlists and people." />
      <div className="mb-4"><Tabs label="Report status" value={status} onChange={setStatus} options={[{ value: 'open', label: 'Open' }, { value: 'resolved', label: 'Resolved' }, { value: 'dismissed', label: 'Dismissed' }]} /></div>
      <DataTable label="Reports" loading={list.isLoading} error={list.isError ? list.error : undefined} onRetry={() => void list.refetch()} rows={list.items} hasMore={list.hasNextPage} loadingMore={list.isFetchingNextPage} onLoadMore={() => void list.fetchNextPage()} empty={<EmptyState title={status === 'open' ? 'No open reports' : 'Nothing here'} body={status === 'open' ? 'Nothing needs your attention.' : undefined} />}
        columns={[
          { key: 'w', header: 'Reported', cell: (r) => <div><p className="font-semibold capitalize">{r.targetType}</p><code className="text-xs text-muted">{r.targetId}</code></div> },
          { key: 'r', header: 'Reason', cell: (r) => <div><p className="capitalize">{r.reason}</p>{r.details && <p className="max-w-xs text-xs text-muted">{r.details}</p>}</div> },
          { key: 'b', header: 'Reported by', cell: (r) => r.reporter?.displayName ?? 'Deleted user' },
          { key: 't', header: 'When', cell: (r) => timeAgo(r.createdAt) },
          { key: 's', header: 'Status', cell: (r) => <div><StatusBadge status={r.status} />{r.resolution && <p className="mt-1 max-w-[12rem] text-xs text-muted">{r.resolution}</p>}</div> },
          { key: 'x', header: '', align: 'right', cell: (r) => r.status === 'open' ? <Button size="sm" onClick={() => setTarget(r)} aria-label={`Review report on ${r.targetType} ${r.targetId}`}>Review</Button> : null },
        ]} />
      <Modal open={!!target} onClose={close} title="Review report">
        {target && <div className="space-y-4"><p className="text-sm"><b className="capitalize">{target.reason}</b> report on a {target.targetType}{target.details ? `: “${target.details}”` : '.'}</p>
          <Field label="Resolution note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} hint="Recorded in the audit log." />
          {target.targetType === 'song' && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={takedown} onChange={(e) => setTakedown(e.target.checked)} className="size-4 accent-[var(--brand)]" />Remove the song from the catalogue</label>}
          <div className="flex justify-end gap-2"><Button variant="ghost" loading={resolve.isPending} onClick={() => submit('dismissed')}>Dismiss</Button><Button loading={resolve.isPending} onClick={() => submit('resolved')}>Resolve</Button></div></div>}
      </Modal>
    </>
  );
}

/* ---------------- Subscriptions ---------------- */
export function Subscriptions() {
  const list = useCursorList<SubscriptionRow>(['subscriptions'], '/admin/subscriptions', { limit: 25 });
  return (
    <>
      <PageHeader title="Subscriptions" subtitle="Plans change only from verified payment-provider events or admin grants." />
      <DataTable label="Subscriptions" loading={list.isLoading} error={list.isError ? list.error : undefined} onRetry={() => void list.refetch()} rows={list.items} hasMore={list.hasNextPage} loadingMore={list.isFetchingNextPage} onLoadMore={() => void list.fetchNextPage()} empty={<EmptyState title="No subscriptions yet" body="Paid and manually granted plans appear here." />}
        columns={[{ key: 'u', header: 'User', cell: (s) => s.user?.email ?? '—' }, { key: 'p', header: 'Plan', cell: (s) => <span className="capitalize">{s.plan}</span> }, { key: 's', header: 'Status', cell: (s) => <StatusBadge status={s.status} /> }, { key: 'v', header: 'Source', cell: (s) => (s.provider === 'none' ? 'Admin grant' : s.provider) }, { key: 'e', header: 'Period ends', cell: (s) => (s.currentPeriodEnd ? fmtDate(s.currentPeriodEnd) : 'No end date') }]} />
    </>
  );
}

/* ---------------- Audit log ---------------- */
export function Audit() {
  const [term, setTerm] = useState(''); const action = useDebounced(term.trim());
  const list = useCursorList<AuditEntry>(['audit', action], '/admin/audit-logs', { limit: 30, ...(action ? { action } : {}) });
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      <PageHeader title="Audit log" subtitle="Every privileged action, who did it, and what changed." />
      <div className="mb-4"><SearchBox value={term} onChange={setTerm} placeholder="Exact action, e.g. user.update" label="Filter by action" /></div>
      <DataTable label="Audit log" loading={list.isLoading} error={list.isError ? list.error : undefined} onRetry={() => void list.refetch()} rows={list.items} hasMore={list.hasNextPage} loadingMore={list.isFetchingNextPage} onLoadMore={() => void list.fetchNextPage()} empty={<EmptyState title="No entries" />}
        columns={[
          { key: 'a', header: 'Action', cell: (a) => <code className="text-xs font-semibold">{a.action}</code> },
          { key: 'w', header: 'By', cell: (a) => a.actor?.displayName ?? 'System' },
          { key: 't', header: 'Target', cell: (a) => (a.targetType ? <span><span className="capitalize">{a.targetType}</span> <code className="text-xs text-muted">…{a.targetId?.slice(-6)}</code></span> : '—') },
          { key: 'd', header: 'When', cell: (a) => <time dateTime={a.at} title={new Date(a.at).toLocaleString()}>{timeAgo(a.at)}</time> },
          { key: 'c', header: 'Changes', cell: (a) => (a.before || a.after) ? (open === a.id ? <div className="max-w-sm space-y-1 text-xs"><pre className="overflow-auto rounded bg-surface2 p-2">{JSON.stringify({ before: a.before, after: a.after }, null, 2)}</pre><button className="text-brand" onClick={() => setOpen(null)}>Hide</button></div> : <button className="text-sm text-brand" onClick={() => setOpen(a.id)} aria-label={`Show changes for ${a.action}`}>View</button>) : <span className="text-muted">—</span> },
        ]} />
    </>
  );
}

/* ---------------- Artist: upload + profile ---------------- */
export function UploadPage() {
  const admin = useAuth((s) => s.user)?.role === 'admin';
  return <><PageHeader title="Upload a song" subtitle={admin ? 'Admin uploads are published immediately.' : 'Your upload is reviewed before it goes live.'} /><UploadForm mode={admin ? 'admin' : 'artist'} /></>;
}

export function MyProfile() {
  const q = useArtistProfile();
  const [name, setName] = useState<string | null>(null); const [bio, setBio] = useState<string | null>(null); const [img, setImg] = useState<string | null>(null);
  const save = useAction((b: object) => send('patch', '/artist-dashboard/profile', b), [['artist-profile']]);
  if (q.isLoading) return <><PageHeader title="Profile" /><Skeleton className="h-64 max-w-xl" /></>;
  if (q.isError || !q.data) return <><PageHeader title="Profile" /><ErrorState error={q.error} onRetry={() => void q.refetch()} /></>;
  const a = q.data;
  const dirty = name !== null || bio !== null || img !== null;
  return (
    <>
      <PageHeader title="Artist profile" subtitle={a.verified ? '✔ Verified artist' : 'Verification is granted by SoundWave staff.'} />
      <form className="max-w-xl space-y-4" onSubmit={(e) => { e.preventDefault(); const patch = { ...(name !== null ? { name: name.trim() } : {}), ...(bio !== null ? { bio } : {}), ...(img !== null && img ? { imageUrl: img } : {}) }; save.mutate(patch, { onSuccess: () => { toast.ok('Profile saved'); setName(null); setBio(null); setImg(null); }, onError: err }); }}>
        <Field label="Artist name" value={name ?? a.name} onChange={(e) => setName(e.target.value)} maxLength={120} />
        <div className="space-y-1.5"><label htmlFor="bio" className="text-sm font-medium">Bio</label><textarea id="bio" rows={5} value={bio ?? a.bio ?? ''} onChange={(e) => setBio(e.target.value)} maxLength={4000} className="w-full rounded-xl border border-line bg-surface2 px-3.5 py-2.5" /></div>
        <Field label="Image URL" type="url" value={img ?? a.imageUrl ?? ''} onChange={(e) => setImg(e.target.value)} placeholder="https://…" />
        <Button type="submit" loading={save.isPending} disabled={!dirty || (name !== null && !name.trim())}>Save changes</Button>
      </form>
    </>
  );
}

