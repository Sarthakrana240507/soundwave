import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAction, useCursorList, send } from '@/api/hooks';
import type { AdminSong, ModStatus } from '@/api/types';
import { Confirm, DataTable, PageHeader, StatusBadge, Tabs } from '@/components/data';
import { Button, EmptyState, Field, Modal, toast } from '@/components/ui';
import { get, toApiError } from '@/lib/api';
import { fmtCount, fmtTime } from '@/lib/format';
import { useAnalytics } from '@/api/hooks';
import { useAuth } from '@/auth/store';

type Filter = ModStatus | 'all';

function Preview({ song, onClose }: { song: AdminSong; onClose: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { let live = true; get<{ url: string }>(`/songs/${song.id}/stream-url`).then((r) => live && setUrl(r.data.url)).catch((e) => live && setErr(toApiError(e).message)); return () => { live = false; }; }, [song.id]);
  return (
    <Modal open onClose={onClose} title={`Preview · ${song.title}`}>
      {err ? <p role="alert" className="text-sm text-danger">{err}</p> : url ? <audio controls autoPlay src={url} className="w-full" /> : <p className="text-sm text-muted">Loading…</p>}
    </Modal>
  );
}

function EditSong({ song, onClose, onSaved, admin }: { song: AdminSong; onClose: () => void; onSaved: () => void; admin: boolean }) {
  const [title, setTitle] = useState(song.title);
  const [license, setLicense] = useState(song.license);
  const [explicit, setExplicit] = useState(song.explicit);
  const [premium, setPremium] = useState(song.premiumOnly);
  const save = useAction(() => send('patch', admin ? `/admin/songs/${song.id}` : `/songs/${song.id}`, { title: title.trim(), license, explicit, ...(admin ? { premiumOnly: premium } : {}) }));
  return (
    <Modal open onClose={onClose} title="Edit song">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined, { onSuccess: () => { toast.ok('Saved'); onSaved(); onClose(); }, onError: (er) => toast.error(toApiError(er).message) }); }}>
        <Field label="Title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
        <Field label="License" value={license} onChange={(e) => setLicense(e.target.value)} maxLength={120} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={explicit} onChange={(e) => setExplicit(e.target.checked)} className="size-4 accent-[var(--brand)]" />Explicit</label>
        {admin && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={premium} onChange={(e) => setPremium(e.target.checked)} className="size-4 accent-[var(--brand)]" />Premium only</label>}
        <Button type="submit" className="w-full" loading={save.isPending} disabled={!title.trim() || !license.trim()}>Save</Button>
      </form>
    </Modal>
  );
}

/** Admin: every song in every state. Artist: their own songs (same table, fewer actions). */
export default function Songs({ mine = false }: { mine?: boolean }) {
  const admin = useAuth((s) => s.user)?.role === 'admin';
  const [filter, setFilter] = useState<Filter>(mine ? 'all' : 'pending');
  const url = mine ? '/artist-dashboard/songs' : '/admin/songs';
  const list = useCursorList<AdminSong>(['songs', url, filter], url, { limit: 25, ...(filter !== 'all' ? { status: filter } : {}) });
  const pending = useAnalytics(30).data?.moderation.pendingSongs;
  const [preview, setPreview] = useState<AdminSong | null>(null);
  const [edit, setEdit] = useState<AdminSong | null>(null);
  const [removing, setRemoving] = useState<AdminSong | null>(null);
  const setStatus = useAction(({ id, status }: { id: string; status: ModStatus }) => send('patch', `/admin/songs/${id}`, { status }), [['songs'], ['analytics']]);
  const remove = useAction((id: string) => send('delete', mine ? `/songs/${id}` : `/admin/songs/${id}`), [['songs'], ['analytics']]);
  const act = (id: string, status: ModStatus, msg: string) => setStatus.mutate({ id, status }, { onSuccess: () => toast.ok(msg), onError: (e) => toast.error(toApiError(e).message) });
  return (
    <>
      <PageHeader title={mine ? 'My songs' : 'Songs'} subtitle={mine ? 'Everything you uploaded, with its review status.' : 'Review uploads and manage the catalogue.'} actions={<Link to={mine ? '/my/upload' : '/upload'}><Button>Upload song</Button></Link>} />
      <div className="mb-4"><Tabs label="Status" value={filter} onChange={setFilter} options={[...(mine ? [] : [{ value: 'pending' as Filter, label: 'Needs review', count: pending }]), ...(mine ? [{ value: 'pending' as Filter, label: 'In review' }] : []), { value: 'approved', label: 'Live' }, { value: 'removed', label: 'Removed' }, { value: 'all', label: 'All' }]} /></div>
      <DataTable label="Songs" loading={list.isLoading} error={list.isError ? list.error : undefined} onRetry={() => void list.refetch()} rows={list.items} hasMore={list.hasNextPage} loadingMore={list.isFetchingNextPage} onLoadMore={() => void list.fetchNextPage()}
        empty={<EmptyState title={filter === 'pending' ? 'Nothing waiting for review' : 'No songs here'} body={filter === 'pending' ? "You're all caught up." : undefined} />}
        columns={[
          { key: 't', header: 'Title', cell: (s) => <div><p className="font-semibold">{s.title}{s.explicit && <span className="ml-2 rounded bg-surface2 px-1 text-[10px] font-bold text-muted">E</span>}{s.premiumOnly && <span className="ml-2 rounded brand-gradient px-1 text-[10px] font-bold text-onbrand">PREMIUM</span>}</p><p className="text-xs text-muted">{s.license}</p></div> },
          { key: 'a', header: 'Artist / album', cell: (s) => <div><p>{s.artist?.name}</p><p className="text-xs text-muted">{s.album?.title ?? 'Single'}</p></div> },
          { key: 'd', header: 'Length', cell: (s) => fmtTime(s.durationSec) },
          { key: 'p', header: 'Plays', align: 'right', cell: (s) => fmtCount(s.playCount) },
          { key: 's', header: 'Status', cell: (s) => <StatusBadge status={s.status} /> },
          { key: 'x', header: '', align: 'right', cell: (s) => (
            <div className="flex flex-wrap justify-end gap-1.5">
              <Button size="sm" variant="ghost" onClick={() => setPreview(s)} aria-label={`Preview ${s.title}`}>Preview</Button>
              {admin && s.status !== 'approved' && <Button size="sm" onClick={() => act(s.id, 'approved', `Published “${s.title}”`)} aria-label={`Approve ${s.title}`}>Approve</Button>}
              {admin && s.status === 'pending' && <Button size="sm" variant="secondary" onClick={() => setRemoving(s)} aria-label={`Reject ${s.title}`}>Reject</Button>}
              {s.status !== 'removed' && <Button size="sm" variant="ghost" onClick={() => setEdit(s)} aria-label={`Edit ${s.title}`}>Edit</Button>}
              {s.status === 'approved' && <Button size="sm" variant="ghost" onClick={() => setRemoving(s)} aria-label={`Remove ${s.title}`}>Remove</Button>}
            </div>) },
        ]} />
      {preview && <Preview song={preview} onClose={() => setPreview(null)} />}
      {edit && <EditSong song={edit} admin={admin} onClose={() => setEdit(null)} onSaved={() => void list.refetch()} />}
      <Confirm open={!!removing} danger title={removing?.status === 'pending' ? 'Reject this song?' : 'Remove this song?'} confirmLabel={removing?.status === 'pending' ? 'Reject' : 'Remove'} busy={remove.isPending} onClose={() => setRemoving(null)}
        body={<>“{removing?.title}” will be hidden from listeners and its audio file deleted. Playlists keep their place but skip it. This can't be undone.</>}
        onConfirm={() => removing && remove.mutate(removing.id, { onSuccess: () => { toast.ok('Removed'); setRemoving(null); }, onError: (e) => toast.error(toApiError(e).message) })} />
    </>
  );
}
