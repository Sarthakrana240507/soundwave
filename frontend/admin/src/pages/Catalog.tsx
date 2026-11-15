import { useState } from 'react';
import { useAction, useCursorList, useGenres, send, get } from '@/api/hooks';
import { useQuery } from '@tanstack/react-query';
import type { AdminAlbum, AdminArtist, AdminUser, ModStatus } from '@/api/types';
import { Confirm, DataTable, PageHeader, SearchBox, StatusBadge, Tabs, useDebounced } from '@/components/data';
import { Button, EmptyState, Field, Modal, toast } from '@/components/ui';
import { toApiError } from '@/lib/api';
import { fmtCount, fmtDate } from '@/lib/format';

const err = (e: unknown) => toast.error(toApiError(e).message);

/* ---------------- Artists ---------------- */
function CreateArtist({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState(''); const [bio, setBio] = useState(''); const [image, setImage] = useState(''); const [verified, setVerified] = useState(false);
  const [term, setTerm] = useState(''); const q = useDebounced(term.trim());
  const [owner, setOwner] = useState<AdminUser | null>(null);
  const users = useQuery({ queryKey: ['pick-owner', q], enabled: q.length > 1 && !owner, queryFn: async () => (await get<AdminUser[]>('/admin/users', { q, limit: 6, status: 'active' })).data });
  const create = useAction(() => send('post', '/admin/artists', { name: name.trim(), ...(bio ? { bio } : {}), ...(image ? { imageUrl: image } : {}), verified, ...(owner ? { ownerUserId: owner.id } : {}) }), [['artists']]);
  return (
    <Modal open onClose={onClose} title="New artist">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); create.mutate(undefined, { onSuccess: () => { toast.ok('Artist created'); onClose(); }, onError: err }); }}>
        <Field label="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
        <Field label="Bio" value={bio} onChange={(e) => setBio(e.target.value)} />
        <Field label="Image URL" type="url" value={image} onChange={(e) => setImage(e.target.value)} placeholder="https://…" />
        <div className="space-y-1.5"><p className="text-sm font-medium">Account that manages this artist <span className="text-muted">(optional)</span></p>
          {owner ? <div className="flex items-center justify-between rounded-xl bg-surface2 px-3.5 py-2.5 text-sm"><span>{owner.displayName} · {owner.email}</span><button type="button" className="text-brand" onClick={() => setOwner(null)}>Change</button></div> : <>
            <input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search users by name or email" aria-label="Search users" className="w-full rounded-xl border border-line bg-surface2 px-3.5 py-2.5 text-sm" />
            <ul>{(users.data ?? []).map((u) => <li key={u.id}><button type="button" onClick={() => setOwner(u)} className="w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-surface2">{u.displayName} <span className="text-muted">{u.email}</span></button></li>)}</ul></>}
          <p className="text-xs text-muted">Linking an account makes it an artist account and lets them upload.</p></div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={verified} onChange={(e) => setVerified(e.target.checked)} className="size-4 accent-[var(--brand)]" />Verified badge</label>
        <Button type="submit" className="w-full" loading={create.isPending} disabled={!name.trim()}>Create artist</Button>
      </form>
    </Modal>
  );
}

export function Artists() {
  const [term, setTerm] = useState(''); const q = useDebounced(term.trim());
  const [status, setStatus] = useState<ModStatus | 'all'>('all');
  const [creating, setCreating] = useState(false);
  const list = useCursorList<AdminArtist>(['artists', q, status], '/admin/artists', { limit: 25, ...(q ? { q } : {}), ...(status !== 'all' ? { status } : {}) });
  const update = useAction(({ id, ...patch }: { id: string; verified?: boolean; status?: ModStatus }) => send('patch', `/admin/artists/${id}`, patch), [['artists']]);
  const go = (id: string, patch: { verified?: boolean; status?: ModStatus }, msg: string) => update.mutate({ id, ...patch }, { onSuccess: () => toast.ok(msg), onError: err });
  return (
    <>
      <PageHeader title="Artists" actions={<Button onClick={() => setCreating(true)}>New artist</Button>} />
      <div className="mb-4 flex flex-wrap items-center gap-3"><SearchBox value={term} onChange={setTerm} placeholder="Search artists" label="Search artists" /><Tabs label="Status" value={status} onChange={setStatus} options={[{ value: 'all', label: 'All' }, { value: 'approved', label: 'Live' }, { value: 'pending', label: 'Pending' }, { value: 'removed', label: 'Removed' }]} /></div>
      <DataTable label="Artists" loading={list.isLoading} error={list.isError ? list.error : undefined} onRetry={() => void list.refetch()} rows={list.items} hasMore={list.hasNextPage} loadingMore={list.isFetchingNextPage} onLoadMore={() => void list.fetchNextPage()} empty={<EmptyState title="No artists found" />}
        columns={[
          { key: 'n', header: 'Artist', cell: (a) => <div><p className="font-semibold">{a.name}{a.verified && <span className="ml-2 text-xs text-brand" title="Verified">✔ verified</span>}</p><p className="text-xs text-muted">{a.ownerUserId ? 'Has a managing account' : 'No managing account'}</p></div> },
          { key: 'f', header: 'Followers', align: 'right', cell: (a) => fmtCount(a.followerCount) },
          { key: 'm', header: 'Monthly listeners', align: 'right', cell: (a) => fmtCount(a.monthlyListeners) },
          { key: 's', header: 'Status', cell: (a) => <StatusBadge status={a.status} /> },
          { key: 'x', header: '', align: 'right', cell: (a) => <div className="flex justify-end gap-1.5"><Button size="sm" variant="ghost" onClick={() => go(a.id, { verified: !a.verified }, a.verified ? 'Badge removed' : 'Artist verified')}>{a.verified ? 'Unverify' : 'Verify'}</Button>{a.status === 'approved' ? <Button size="sm" variant="ghost" onClick={() => go(a.id, { status: 'removed' }, 'Artist hidden')}>Hide</Button> : <Button size="sm" onClick={() => go(a.id, { status: 'approved' }, 'Artist is live')}>Approve</Button>}</div> },
        ]} />
      {creating && <CreateArtist onClose={() => setCreating(false)} />}
    </>
  );
}

/* ---------------- Albums ---------------- */
function CreateAlbum({ onClose }: { onClose: () => void }) {
  const [title, setTitle] = useState(''); const [date, setDate] = useState(new Date().toISOString().slice(0, 10)); const [cover, setCover] = useState(''); const [type, setType] = useState('album');
  const [term, setTerm] = useState(''); const q = useDebounced(term.trim()); const [artist, setArtist] = useState<AdminArtist | null>(null);
  const found = useQuery({ queryKey: ['pick-artist-a', q], enabled: q.length > 0 && !artist, queryFn: async () => (await get<AdminArtist[]>('/admin/artists', { q, limit: 6, status: 'approved' })).data });
  const create = useAction(() => send('post', '/admin/albums', { title: title.trim(), artistId: artist!.id, releaseDate: date, type, ...(cover ? { coverUrl: cover } : {}) }), [['albums']]);
  return (
    <Modal open onClose={onClose} title="New album">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); create.mutate(undefined, { onSuccess: () => { toast.ok('Album created'); onClose(); }, onError: err }); }}>
        <Field label="Title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
        {artist ? <div className="flex items-center justify-between rounded-xl bg-surface2 px-3.5 py-2.5 text-sm"><span>Artist: <b>{artist.name}</b></span><button type="button" className="text-brand" onClick={() => setArtist(null)}>Change</button></div> : <div className="space-y-1.5"><input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search artists" aria-label="Search artists" className="w-full rounded-xl border border-line bg-surface2 px-3.5 py-2.5 text-sm" /><ul>{(found.data ?? []).map((a) => <li key={a.id}><button type="button" onClick={() => setArtist(a)} className="w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-surface2">{a.name}</button></li>)}</ul></div>}
        <div className="grid grid-cols-2 gap-3"><Field label="Release date" type="date" value={date} onChange={(e) => setDate(e.target.value)} /><div className="space-y-1.5"><label htmlFor="atype" className="text-sm font-medium">Type</label><select id="atype" value={type} onChange={(e) => setType(e.target.value)} className="w-full rounded-xl border border-line bg-surface2 px-3.5 py-2.5"><option value="album">Album</option><option value="ep">EP</option><option value="single">Single</option></select></div></div>
        <Field label="Cover URL" type="url" value={cover} onChange={(e) => setCover(e.target.value)} placeholder="https://…" />
        <Button type="submit" className="w-full" loading={create.isPending} disabled={!title.trim() || !artist || !date}>Create album</Button>
      </form>
    </Modal>
  );
}

const albumColumns = (extra?: (a: AdminAlbum) => React.ReactNode) => [
  { key: 't', header: 'Album', cell: (a: AdminAlbum) => <div><p className="font-semibold">{a.title}</p><p className="text-xs text-muted capitalize">{a.type} · {a.artist?.name}</p></div> },
  { key: 'r', header: 'Released', cell: (a: AdminAlbum) => fmtDate(a.releaseDate) },
  { key: 'k', header: 'Tracks', align: 'right' as const, cell: (a: AdminAlbum) => a.trackCount },
  { key: 's', header: 'Status', cell: (a: AdminAlbum) => <StatusBadge status={a.status} /> },
  ...(extra ? [{ key: 'x', header: '', align: 'right' as const, cell: extra }] : []),
];

export function Albums() {
  const [status, setStatus] = useState<ModStatus | 'all'>('all');
  const [creating, setCreating] = useState(false);
  const list = useCursorList<AdminAlbum>(['albums', status], '/admin/albums', { limit: 25, ...(status !== 'all' ? { status } : {}) });
  const update = useAction(({ id, status: s }: { id: string; status: ModStatus }) => send('patch', `/admin/albums/${id}`, { status: s }), [['albums']]);
  const go = (id: string, s: ModStatus, msg: string) => update.mutate({ id, status: s }, { onSuccess: () => toast.ok(msg), onError: err });
  return (
    <>
      <PageHeader title="Albums" actions={<Button onClick={() => setCreating(true)}>New album</Button>} />
      <div className="mb-4"><Tabs label="Status" value={status} onChange={setStatus} options={[{ value: 'all', label: 'All' }, { value: 'pending', label: 'Needs review' }, { value: 'approved', label: 'Live' }, { value: 'removed', label: 'Removed' }]} /></div>
      <DataTable label="Albums" loading={list.isLoading} error={list.isError ? list.error : undefined} onRetry={() => void list.refetch()} rows={list.items} hasMore={list.hasNextPage} loadingMore={list.isFetchingNextPage} onLoadMore={() => void list.fetchNextPage()} empty={<EmptyState title="No albums" />}
        columns={albumColumns((a) => <div className="flex justify-end gap-1.5">{a.status !== 'approved' && <Button size="sm" onClick={() => go(a.id, 'approved', 'Album is live')}>Approve</Button>}{a.status !== 'removed' && <Button size="sm" variant="ghost" onClick={() => go(a.id, 'removed', 'Album removed')}>Remove</Button>}</div>)} />
      {creating && <CreateAlbum onClose={() => setCreating(false)} />}
    </>
  );
}

export function MyAlbums() {
  const q = useQuery({ queryKey: ['my-albums'], queryFn: async () => (await get<AdminAlbum[]>('/artist-dashboard/albums')).data });
  const genres = useGenres();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(''); const [date, setDate] = useState(new Date().toISOString().slice(0, 10)); const [type, setType] = useState('album'); const [picked, setPicked] = useState<string[]>([]);
  const create = useAction(() => send('post', '/artist-dashboard/albums', { title: title.trim(), releaseDate: date, type, genreIds: picked }), [['my-albums']]);
  return (
    <>
      <PageHeader title="My albums" subtitle="New albums are reviewed before they go live." actions={<Button onClick={() => setOpen(true)}>New album</Button>} />
      <DataTable label="My albums" loading={q.isLoading} error={q.isError ? q.error : undefined} onRetry={() => void q.refetch()} rows={q.data ?? []} empty={<EmptyState title="No albums yet" body="Create an album, then attach songs to it when you upload." />} columns={albumColumns()} />
      <Modal open={open} onClose={() => setOpen(false)} title="New album">
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); create.mutate(undefined, { onSuccess: () => { toast.ok('Submitted for review'); setOpen(false); setTitle(''); }, onError: err }); }}>
          <Field label="Title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
          <div className="grid grid-cols-2 gap-3"><Field label="Release date" type="date" value={date} onChange={(e) => setDate(e.target.value)} /><div className="space-y-1.5"><label htmlFor="mtype" className="text-sm font-medium">Type</label><select id="mtype" value={type} onChange={(e) => setType(e.target.value)} className="w-full rounded-xl border border-line bg-surface2 px-3.5 py-2.5"><option value="album">Album</option><option value="ep">EP</option><option value="single">Single</option></select></div></div>
          <fieldset className="flex flex-wrap gap-2"><legend className="mb-1 text-sm font-medium">Genres</legend>{(genres.data ?? []).map((g) => <label key={g.id} className={`cursor-pointer rounded-full border px-3 py-1 text-sm ${picked.includes(g.id) ? 'brand-gradient border-transparent text-onbrand' : 'border-line'}`}><input type="checkbox" className="sr-only" checked={picked.includes(g.id)} onChange={() => setPicked((p) => (p.includes(g.id) ? p.filter((x) => x !== g.id) : p.length < 5 ? [...p, g.id] : p))} />{g.name}</label>)}</fieldset>
          <Button type="submit" className="w-full" loading={create.isPending} disabled={!title.trim()}>Submit for review</Button>
        </form>
      </Modal>
    </>
  );
}

/* ---------------- Genres ---------------- */
export function Genres() {
  const q = useGenres();
  const [name, setName] = useState('');
  const [color, setColor] = useState('#8b6dff');
  const [del, setDel] = useState<{ id: string; name: string } | null>(null);
  const create = useAction(() => send('post', '/admin/genres', { name: name.trim(), color }), [['genres']]);
  const remove = useAction((id: string) => send('delete', `/admin/genres/${id}`), [['genres']]);
  return (
    <>
      <PageHeader title="Genres" subtitle="Used for browsing, recommendations and tagging." />
      <form className="mb-6 flex max-w-xl flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); create.mutate(undefined, { onSuccess: () => { setName(''); toast.ok('Genre added'); }, onError: err }); }}>
        <div className="min-w-48 flex-1"><Field label="New genre" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} /></div>
        <label className="flex flex-col gap-1.5 text-sm font-medium">Colour<input type="color" value={color} onChange={(e) => setColor(e.target.value)} aria-label="Genre colour" className="h-10 w-14 rounded-lg border border-line bg-surface2" /></label>
        <Button type="submit" loading={create.isPending} disabled={!name.trim()}>Add</Button>
      </form>
      <DataTable label="Genres" loading={q.isLoading} error={q.isError ? q.error : undefined} onRetry={() => void q.refetch()} rows={q.data ?? []} empty={<EmptyState title="No genres yet" body="Add one above." />}
        columns={[{ key: 'n', header: 'Genre', cell: (g) => <span className="flex items-center gap-2"><span aria-hidden className="size-3 rounded-full" style={{ background: g.color ?? 'var(--muted)' }} /><b>{g.name}</b></span> }, { key: 's', header: 'Slug', cell: (g) => <code className="text-xs text-muted">{g.slug}</code> }, { key: 'x', header: '', align: 'right', cell: (g) => <Button size="sm" variant="ghost" onClick={() => setDel({ id: g.id, name: g.name })} aria-label={`Delete ${g.name}`}>Delete</Button> }]} />
      <Confirm open={!!del} danger title="Delete genre?" confirmLabel="Delete" busy={remove.isPending} onClose={() => setDel(null)} body={<>“{del?.name}” will be deleted. Genres that songs or albums still use can't be deleted.</>} onConfirm={() => del && remove.mutate(del.id, { onSuccess: () => { toast.ok('Genre deleted'); setDel(null); }, onError: (e) => { err(e); setDel(null); } })} />
    </>
  );
}
