import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { qk, usePlaylist } from '@/api/hooks';
import type { Playlist, PublicUser, Song } from '@/api/types';
import { ListSkeleton } from '@/components/cards';
import { Icon } from '@/components/icons';
import { SongRow } from '@/components/songs';
import { Avatar, Button, Cover, EmptyState, Field, IconButton, Modal, QueryBoundary, Skeleton, toast } from '@/components/ui';
import { useAuth } from '@/auth/store';
import { get, send, toApiError } from '@/lib/api';
import { emitAck, getSocket } from '@/lib/socket';
import { timeAgo } from '@/lib/format';
import { usePlayer } from '@/player/store';



/** Applies a playlist edit; on a stale-version 409 it refetches the latest state and tells the user instead of silently overwriting. */
function useEdit(id: string) {
  const qc = useQueryClient();
  const key = qk.playlist(id);
  return async <T,>(fn: (version: number) => Promise<T>, optimistic?: (p: Playlist) => Playlist) => {
    const prev = qc.getQueryData<Playlist>(key);
    if (prev && optimistic) qc.setQueryData<Playlist>(key, optimistic(prev));
    try {
      const out = await fn(prev?.version ?? 0);
      await qc.invalidateQueries({ queryKey: key });
      void qc.invalidateQueries({ queryKey: ['playlists'] });
      return out;
    } catch (e) {
      if (prev) qc.setQueryData(key, prev); // roll back the optimistic change
      const err = toApiError(e);
      if (err.code === 'VERSION_CONFLICT') {
        toast.error('Someone else just edited this playlist. We loaded their changes — try again.');
        void qc.invalidateQueries({ queryKey: key });
      } else toast.error(err.message);
      throw e;
    }
  };
}

function PeoplePicker({ onPick }: { onPick: (u: PublicUser) => void }) {
  const [term, setTerm] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => { const t = setTimeout(() => setDebounced(term.trim()), 300); return () => clearTimeout(t); }, [term]);
  const me = useAuth((s) => s.user?.id);
  const res = useQuery({ queryKey: ['people', debounced], enabled: debounced.length > 1, queryFn: async () => (await get<{ users: PublicUser[] }>('/search', { q: debounced, type: 'user', limit: 8 })).data.users });
  return (
    <div className="space-y-2">
      <input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search people by name" aria-label="Search people" className="w-full rounded-xl border border-line bg-surface2 px-3 py-2 text-sm" />
      <ul className="max-h-56 space-y-1 overflow-auto">
        {(res.data ?? []).filter((u) => u.id !== me).map((u) => <li key={u.id}><button onClick={() => onPick(u)} className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-surface2"><Avatar name={u.displayName} src={u.avatarUrl} size={32} /><span className="truncate">{u.displayName}</span></button></li>)}
        {debounced.length > 1 && res.data?.length === 0 && <li className="px-2 py-3 text-sm text-muted">No one found.</li>}
      </ul>
    </div>
  );
}

function Share({ pl, onClose }: { pl: Playlist; onClose: () => void }) {
  const copy = async () => { try { const { data } = await get<{ url: string }>(`/playlists/${pl.id}/share`); await navigator.clipboard.writeText(data.url); toast.ok('Link copied'); onClose(); } catch (e) { toast.error(toApiError(e).message); } };
  return <Modal open onClose={onClose} title="Share playlist">{pl.visibility === 'public' ? <Button className="w-full" onClick={() => void copy()}>Copy link</Button> : <p className="text-sm text-muted">This playlist is private. Make it public in Edit to get a shareable link.</p>}</Modal>;
}

function HistoryModal({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useQuery({ queryKey: ['playlist-history', id], queryFn: async () => (await get<{ version: number; action: string; at: string; by: { displayName: string } | null }[]>(`/playlists/${id}/history`)).data });
  return (
    <Modal open onClose={onClose} title="Version history">
      {q.isLoading ? <ListSkeleton n={3} /> : q.isError ? <p role="alert" className="text-sm text-danger">Couldn't load history.</p> : (
        <ol className="max-h-80 space-y-2 overflow-auto">{q.data!.map((h) => <li key={h.version} className="flex items-center justify-between rounded-lg bg-surface2 px-3 py-2 text-sm"><span><b>v{h.version}</b> · {h.action}</span><span className="text-muted">{h.by?.displayName ?? 'someone'} · {timeAgo(h.at)}</span></li>)}</ol>
      )}
    </Modal>
  );
}

function EditModal({ pl, onClose }: { pl: Playlist; onClose: () => void }) {
  const edit = useEdit(pl.id);
  const [name, setName] = useState(pl.name);
  const [desc, setDesc] = useState(pl.description ?? '');
  const [vis, setVis] = useState(pl.visibility);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await edit((v) => send('patch', `/playlists/${pl.id}`, { name: name.trim(), description: desc, visibility: vis, expectedVersion: v })); toast.ok('Saved'); onClose(); } catch { /* toasted */ } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title="Edit playlist">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <Field label="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
        <Field label="Description" value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={500} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={vis === 'public'} onChange={(e) => setVis(e.target.checked ? 'public' : 'private')} className="size-4 accent-[var(--brand)]" />Public</label>
        <Button type="submit" className="w-full" loading={busy} disabled={!name.trim()}>Save</Button>
      </form>
    </Modal>
  );
}

function Collaborators({ pl, onClose }: { pl: Playlist; onClose: () => void }) {
  const qc = useQueryClient();
  const add = useMutation({
    mutationFn: ({ userId, permission }: { userId: string; permission: 'view' | 'edit' }) => send('post', `/playlists/${pl.id}/collaborators`, { userId, permission }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: qk.playlist(pl.id) }); toast.ok('Collaborator added'); },
    onError: (e) => toast.error(toApiError(e).message),
  });
  const remove = useMutation({
    mutationFn: (userId: string) => send('delete', `/playlists/${pl.id}/collaborators/${userId}`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.playlist(pl.id) }),
    onError: (e) => toast.error(toApiError(e).message),
  });
  const [perm, setPerm] = useState<'edit' | 'view'>('edit');
  return (
    <Modal open onClose={onClose} title="Collaborators">
      <div className="space-y-4">
        {pl.collaborators.length > 0 && <ul className="space-y-1">{pl.collaborators.map((c) => <li key={c.userId} className="flex items-center justify-between rounded-lg bg-surface2 px-3 py-2 text-sm"><Link to={`/user/${c.userId}`} className="hover:underline">User …{c.userId.slice(-6)} · {c.permission}</Link><button className="text-danger" onClick={() => remove.mutate(c.userId)}>Remove</button></li>)}</ul>}
        <label className="flex items-center gap-2 text-sm text-muted">Invite as <select value={perm} onChange={(e) => setPerm(e.target.value as 'edit' | 'view')} className="rounded-lg border border-line bg-surface2 px-2 py-1 text-ink"><option value="edit">Can edit</option><option value="view">Can view</option></select></label>
        <PeoplePicker onPick={(u) => add.mutate({ userId: u.id, permission: perm })} />
      </div>
    </Modal>
  );
}

export default function PlaylistPage() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const q = usePlaylist(id);
  const edit = useEdit(id);
  const play = usePlayer((s) => s.playQueue);
  const [modal, setModal] = useState<'edit' | 'share' | 'history' | 'collab' | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);

  // live collaboration: refetch when someone else changes the playlist
  useEffect(() => {
    const s = getSocket();
    const onUpdate = (u: { playlistId: string; by: string }) => { if (u.playlistId === id) void qc.invalidateQueries({ queryKey: qk.playlist(id) }); };
    const watch = () => void emitAck('playlist:watch', { playlistId: id }).catch(() => undefined);
    s.on('playlist:updated', onUpdate); s.on('connect', watch);
    if (s.connected) watch();
    return () => { s.off('playlist:updated', onUpdate); s.off('connect', watch); if (s.connected) void emitAck('playlist:unwatch', { playlistId: id }).catch(() => undefined); };
  }, [id, qc]);

  const del = useMutation({ mutationFn: () => send('delete', `/playlists/${id}`), onSuccess: () => { void qc.invalidateQueries({ queryKey: ['playlists'] }); void qc.invalidateQueries({ queryKey: qk.library }); toast.ok('Playlist deleted'); nav('/library', { replace: true }); }, onError: (e) => toast.error(toApiError(e).message) });
  const social = useMutation({
    mutationFn: ({ path, method }: { path: string; method: 'post' | 'delete' }) => send<{ id?: string }>(method, path),
    onSuccess: (r, v) => { void qc.invalidateQueries({ queryKey: qk.playlist(id) }); void qc.invalidateQueries({ queryKey: ['playlists'] }); if (v.path.endsWith('duplicate') && r.data.id) nav(`/playlist/${r.data.id}`); },
    onError: (e) => toast.error(toApiError(e).message),
  });

  return (
    <div className="mx-auto max-w-screen-lg space-y-6">
      <QueryBoundary q={q} skeleton={<div className="space-y-6 pt-4"><div className="flex gap-5"><Skeleton className="size-48" /><div className="flex-1 space-y-3"><Skeleton className="h-10 w-2/3" /><Skeleton className="h-4 w-1/3" /></div></div><ListSkeleton /></div>}>
        {(pl) => {
          const canEdit = pl.role === 'owner' || pl.role === 'editor';
          const tracks = pl.tracks;
          const move = (i: number, dir: -1 | 1) => {
            const j = i + dir;
            if (j < 0 || j >= tracks.length) return;
            const order = tracks.map((t) => t.id);
            [order[i], order[j]] = [order[j]!, order[i]!];
            void edit((v) => send('patch', `/playlists/${id}/songs/order`, { songIds: order, expectedVersion: v }), (p) => ({ ...p, tracks: order.map((sid) => p.tracks.find((t) => t.id === sid)!) })).catch(() => undefined);
          };
          const removeTrack = (s: Song) => void edit((v) => send('delete', `/playlists/${id}/songs/${s.id}`, undefined, { expectedVersion: v }), (p) => ({ ...p, tracks: p.tracks.filter((t) => t.id !== s.id), trackCount: p.trackCount - 1 })).catch(() => undefined);
          return (
            <>
              <header className="flex flex-col items-center gap-5 pt-4 text-center sm:flex-row sm:items-end sm:text-left">
                <div className="w-44 shrink-0 sm:w-52"><Cover id={pl.id} src={pl.coverUrl} title={pl.name} className="shadow-2xl" /></div>
                <div className="min-w-0 space-y-2">
                  <p className="text-xs font-bold uppercase tracking-widest text-muted">{pl.visibility} playlist{pl.collaborative ? ' · collaborative' : ''}</p>
                  <h1 className="text-balance text-4xl font-black tracking-tight sm:text-5xl">{pl.name}</h1>
                  {pl.description && <p className="text-sm text-muted">{pl.description}</p>}
                  <p className="text-sm text-muted">{pl.owner && <Link to={`/user/${pl.owner.id}`} className="font-semibold text-ink hover:underline">{pl.owner.displayName}</Link>} · {pl.trackCount} songs · {pl.followerCount} followers · v{pl.version}</p>
                </div>
              </header>
              <div className="flex flex-wrap items-center gap-2">
                <Button onClick={() => play(tracks, 0, `playlist ${pl.name}`)} disabled={!tracks.length}><Icon name="play" size={16} />Play</Button>
                {pl.role !== 'owner' && <Button variant="secondary" loading={social.isPending} onClick={() => social.mutate({ path: `/playlists/${id}/follow`, method: pl.isFollowing ? 'delete' : 'post' })}>{pl.isFollowing ? 'Following' : 'Follow'}</Button>}
                <Button variant="secondary" onClick={() => social.mutate({ path: `/playlists/${id}/duplicate`, method: 'post' })}>Duplicate</Button>
                <IconButton label="Share" onClick={() => setModal('share')}><Icon name="share" /></IconButton>
                <IconButton label="Version history" onClick={() => setModal('history')}><Icon name="lyrics" /></IconButton>
                {pl.role === 'owner' && <><IconButton label="Edit details" onClick={() => setModal('edit')}><Icon name="edit" /></IconButton><IconButton label="Manage collaborators" onClick={() => setModal('collab')}><Icon name="users" /></IconButton><IconButton label="Delete playlist" onClick={() => setConfirmDel(true)}><Icon name="trash" /></IconButton></>}
              </div>
              {tracks.length === 0 ? <EmptyState title="This playlist is empty" body={canEdit ? 'Use “Add to playlist” from any song to fill it up.' : undefined} action={canEdit ? <Link to="/search"><Button>Find songs</Button></Link> : undefined} /> : (
                <div role="table" aria-label="Tracks">{tracks.map((s, i) => (
                  <SongRow key={s.id} song={s} index={i + 1} context={tracks} contextIndex={i} source={`playlist ${pl.name}`}
                    trailing={canEdit ? <span className="flex"><IconButton label={`Move ${s.title} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</IconButton><IconButton label={`Move ${s.title} down`} disabled={i === tracks.length - 1} onClick={() => move(i, 1)}>↓</IconButton><IconButton label={`Remove ${s.title}`} onClick={() => removeTrack(s)}><Icon name="close" size={16} /></IconButton></span> : undefined} />
                ))}</div>
              )}
              {modal === 'edit' && <EditModal pl={pl} onClose={() => setModal(null)} />}
              {modal === 'share' && <Share pl={pl} onClose={() => setModal(null)} />}
              {modal === 'history' && <HistoryModal id={pl.id} onClose={() => setModal(null)} />}
              {modal === 'collab' && <Collaborators pl={pl} onClose={() => setModal(null)} />}
              <Modal open={confirmDel} onClose={() => setConfirmDel(false)} title="Delete playlist?">
                <p className="mb-4 text-sm text-muted">“{pl.name}” will be deleted for you and everyone who follows it. This can't be undone.</p>
                <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setConfirmDel(false)}>Cancel</Button><Button variant="danger" loading={del.isPending} onClick={() => del.mutate()}>Delete</Button></div>
              </Modal>
            </>
          );
        }}
      </QueryBoundary>
    </div>
  );
}

