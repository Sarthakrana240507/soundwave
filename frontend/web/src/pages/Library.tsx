import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { qk, useCursorList, useLibrary, useRecent } from '@/api/hooks';
import type { Album, Artist, PlaylistBrief, Song } from '@/api/types';
import { ListSkeleton, MediaCard, ShelfSkeleton } from '@/components/cards';
import { SongList } from '@/components/songs';
import { Button, EmptyState, ErrorState, Field, Modal, toast } from '@/components/ui';
import { send, toApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { usePlayer } from '@/player/store';

const TABS = ['playlists', 'liked', 'albums', 'artists', 'history'] as const;
type Tab = (typeof TABS)[number];
const TAB_LABEL: Record<Tab, string> = { playlists: 'Playlists', liked: 'Liked Songs', albums: 'Albums', artists: 'Artists', history: 'Recently played' };

function LoadMore({ q }: { q: { hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown } }) {
  return q.hasNextPage ? <div className="mt-4 flex justify-center"><Button variant="secondary" loading={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>Load more</Button></div> : null;
}

function CreatePlaylist({ open, onClose }: { open: boolean; onClose: () => void }) {
  const nav = useNavigate();
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [vis, setVis] = useState<'private' | 'public'>('private');
  const create = useMutation({
    mutationFn: async () => (await send<PlaylistBrief>('post', '/playlists', { name: name.trim(), visibility: vis })).data,
    onSuccess: (p) => { void qc.invalidateQueries({ queryKey: ['playlists'] }); void qc.invalidateQueries({ queryKey: qk.library }); onClose(); setName(''); nav(`/playlist/${p.id}`); },
    onError: (e) => toast.error(toApiError(e).message),
  });
  return (
    <Modal open={open} onClose={onClose} title="New playlist">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (name.trim()) create.mutate(); }}>
        <Field label="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} autoFocus />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={vis === 'public'} onChange={(e) => setVis(e.target.checked ? 'public' : 'private')} className="size-4 accent-[var(--brand)]" />Make public</label>
        <Button type="submit" className="w-full" loading={create.isPending} disabled={!name.trim()}>Create</Button>
      </form>
    </Modal>
  );
}

function Playlists() {
  const [creating, setCreating] = useState(false);
  const mine = useCursorList<PlaylistBrief>(qk.playlists('mine'), '/playlists', { scope: 'mine', limit: 30 });
  const followed = useCursorList<PlaylistBrief>(qk.playlists('followed'), '/playlists', { scope: 'followed', limit: 30 });
  const grid = 'grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5';
  return (
    <div className="space-y-6">
      <div className="flex justify-end"><Button onClick={() => setCreating(true)}>New playlist</Button></div>
      {mine.isLoading ? <ShelfSkeleton /> : mine.isError ? <ErrorState error={mine.error} onRetry={() => void mine.refetch()} /> : (
        <>
          {mine.items.length === 0 ? <EmptyState title="Create your first playlist" body="Collect songs, share them, or edit together with friends." action={<Button onClick={() => setCreating(true)}>Create playlist</Button>} /> : (
            <div className={grid}>{mine.items.map((p) => <MediaCard key={p.id} to={`/playlist/${p.id}`} id={p.id} title={p.name} subtitle={`${p.trackCount} songs${p.role !== 'owner' ? ` · ${p.owner?.displayName ?? 'shared'}` : ''}${p.collaborative ? ' · collaborative' : ''}`} src={p.coverUrl} />)}</div>
          )}
          <LoadMore q={mine} />
        </>
      )}
      {followed.items.length > 0 && <><h2 className="text-lg font-bold">Following</h2><div className={grid}>{followed.items.map((p) => <MediaCard key={p.id} to={`/playlist/${p.id}`} id={p.id} title={p.name} subtitle={p.owner?.displayName} src={p.coverUrl} />)}</div></>}
      <CreatePlaylist open={creating} onClose={() => setCreating(false)} />
    </div>
  );
}

function Liked() {
  const q = useCursorList<Song>(qk.liked, '/library/liked-songs', { limit: 30 });
  const play = usePlayer((s) => s.playQueue);
  if (q.isLoading) return <ListSkeleton />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.items.length) return <EmptyState title="Songs you like appear here" body="Tap the heart on any track to save it." action={<Link to="/search"><Button>Find music</Button></Link>} />;
  return <><div className="mb-3"><Button onClick={() => play(q.items, 0, 'liked songs')}>Play all</Button></div><SongList songs={q.items} source="liked songs" /><LoadMore q={q} /></>;
}

function Albums() {
  const q = useCursorList<Album>(['library', 'albums'], '/library/albums', { limit: 30 });
  if (q.isLoading) return <ShelfSkeleton />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.items.length) return <EmptyState title="No saved albums" body="Save an album to keep it handy." />;
  return <><div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">{q.items.map((a) => <MediaCard key={a.id} to={`/album/${a.id}`} id={a.id} title={a.title} subtitle={a.artist?.name} src={a.coverUrl} />)}</div><LoadMore q={q} /></>;
}

function Artists() {
  const q = useCursorList<Artist>(['library', 'artists'], '/library/artists', { limit: 30 });
  if (q.isLoading) return <ShelfSkeleton />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.items.length) return <EmptyState title="Follow artists you love" body="Their new releases will show up in your notifications." />;
  return <><div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">{q.items.map((a) => <MediaCard key={a.id} to={`/artist/${a.id}`} id={a.id} title={a.name} subtitle="Artist" src={a.imageUrl} round />)}</div><LoadMore q={q} /></>;
}

function History() {
  const q = useRecent();
  const qc = useQueryClient();
  const clear = useMutation({ mutationFn: () => send('delete', '/history'), onSuccess: () => { void qc.invalidateQueries({ queryKey: qk.recent }); toast.ok('History cleared'); }, onError: (e) => toast.error(toApiError(e).message) });
  if (q.isLoading) return <ListSkeleton />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data?.length) return <EmptyState title="Nothing played yet" body="Your listening history will show up here." />;
  const songs = q.data.map((r) => r.song);
  return <><div className="mb-3 flex justify-end"><Button variant="ghost" size="sm" loading={clear.isPending} onClick={() => clear.mutate()}>Clear history</Button></div><SongList songs={songs} source="history" /></>;
}

export default function Library() {
  const [tab, setTab] = useState<Tab>('playlists');
  const counts = useLibrary().data;
  const n: Record<Tab, number | undefined> = { playlists: counts?.playlists, liked: counts?.likedSongs, albums: counts?.savedAlbums, artists: counts?.followedArtists, history: undefined };
  return (
    <div className="mx-auto max-w-screen-xl space-y-6 pt-2">
      <h1 className="text-3xl font-black tracking-tight">Your Library</h1>
      <div role="tablist" aria-label="Library sections" className="flex flex-wrap gap-2">
        {TABS.map((t) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={cn('rounded-full px-4 py-1.5 text-sm font-semibold', tab === t ? 'brand-gradient text-onbrand' : 'bg-surface hover:bg-surface2')}>{TAB_LABEL[t]}{n[t] !== undefined && <span className="ml-1.5 opacity-70">{n[t]}</span>}</button>)}
      </div>
      <div role="tabpanel">{tab === 'playlists' ? <Playlists /> : tab === 'liked' ? <Liked /> : tab === 'albums' ? <Albums /> : tab === 'artists' ? <Artists /> : <History />}</div>
    </div>
  );
}
