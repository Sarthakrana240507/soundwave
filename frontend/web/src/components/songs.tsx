import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useAddToPlaylist, useLikedIds, useToggleLike, qk } from '@/api/hooks';
import type { PlaylistBrief, Song } from '@/api/types';
import { get, send, toApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { fmtTime } from '@/lib/format';
import { usePlayer } from '@/player/store';
import { Icon } from './icons';
import { Button, Cover, IconButton, Modal, toast } from './ui';

export function LikeButton({ song, className }: { song: Song; className?: string }) {
  const liked = useLikedIds().has(song.id);
  const toggle = useToggleLike();
  return (
    <IconButton
      label={liked ? 'Remove from liked songs' : 'Save to liked songs'}
      aria-pressed={liked}
      className={cn(liked && 'text-brand', className)}
      onClick={(e) => { e.stopPropagation(); toggle.mutate({ id: song.id, liked }, { onError: (err) => toast.error(toApiError(err).message) }); }}
    >
      <Icon name="heart" fill={liked} />
    </IconButton>
  );
}

export function AddToPlaylistModal({ songs, open, onClose }: { songs: Song[]; open: boolean; onClose: () => void }) {
  const lists = useQuery({
    queryKey: [...qk.playlists('mine'), 'picker'], enabled: open,
    queryFn: async () => (await get<PlaylistBrief[]>('/playlists', { scope: 'mine', limit: 50 })).data,
  });
  const add = useAddToPlaylist();
  const [name, setName] = useState('');
  const create = useMutation({ mutationFn: async () => (await send<PlaylistBrief>('post', '/playlists', { name: name.trim() })).data });
  const done = (n: number, dup: number) => { toast.ok(dup === n ? 'Already in that playlist' : `Added ${n - dup} song${n - dup === 1 ? '' : 's'}`); onClose(); };
  const addTo = (playlistId: string) => add.mutate({ playlistId, songIds: songs.map((s) => s.id) }, { onSuccess: (r) => done(songs.length, r.data.skippedDuplicates.length), onError: (e) => toast.error(toApiError(e).message) });
  const editable = (lists.data ?? []).filter((p) => p.role === 'owner' || p.role === 'editor');
  return (
    <Modal open={open} onClose={onClose} title="Add to playlist">
      <form className="mb-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) create.mutate(undefined, { onSuccess: (r) => { setName(''); addTo(r.id); }, onError: (er) => toast.error(toApiError(er).message) }); }}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New playlist name" maxLength={100} aria-label="New playlist name" className="min-w-0 flex-1 rounded-xl border border-line bg-surface2 px-3 py-2 text-sm" />
        <Button size="sm" type="submit" loading={create.isPending} disabled={!name.trim()}>Create</Button>
      </form>
      {lists.isLoading ? <p className="py-6 text-center text-sm text-muted">Loading…</p>
        : lists.isError ? <p role="alert" className="py-6 text-center text-sm text-danger">Couldn't load playlists. <button className="underline" onClick={() => void lists.refetch()}>Retry</button></p>
        : editable.length === 0 ? <p className="py-6 text-center text-sm text-muted">No playlists yet. Create one above.</p>
        : <ul className="scroll-y max-h-72 space-y-1">{editable.map((p) => (
            <li key={p.id}><button disabled={add.isPending} onClick={() => addTo(p.id)} className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left hover:bg-surface2">
              <span className="truncate font-medium">{p.name}</span><span className="text-xs text-muted">{p.trackCount} songs</span>
            </button></li>))}</ul>}
    </Modal>
  );
}

function Menu({ song, onAddToPlaylist, extra }: { song: Song; onAddToPlaylist: () => void; extra?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const { enqueue } = usePlayer();
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', off); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', esc); };
  }, [open]);
  const share = async () => {
    try {
      const { data } = await get<{ url: string }>(`/songs/${song.id}/share`);
      await navigator.clipboard.writeText(data.url);
      toast.ok('Link copied');
    } catch (e) { toast.error(toApiError(e).message); }
  };
  const item = 'block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-surface2';
  return (
    <div ref={ref} className="relative" onClick={(e) => e.stopPropagation()}>
      <IconButton label={`More options for ${song.title}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}><Icon name="more" /></IconButton>
      {open && (
        <div role="menu" className="glass absolute right-0 z-30 mt-1 w-52 rounded-xl border border-line p-1 shadow-2xl" onClick={() => setOpen(false)}>
          <button role="menuitem" className={item} onClick={() => { enqueue(song, true); toast.ok('Playing next'); }}>Play next</button>
          <button role="menuitem" className={item} onClick={() => { enqueue(song); toast.ok('Added to queue'); }}>Add to queue</button>
          <button role="menuitem" className={item} onClick={onAddToPlaylist}>Add to playlist…</button>
          {song.artist && <Link role="menuitem" className={item} to={`/artist/${song.artist.id}`}>Go to artist</Link>}
          {song.album && <Link role="menuitem" className={item} to={`/album/${song.album.id}`}>Go to album</Link>}
          <button role="menuitem" className={item} onClick={() => void share()}>Copy link</button>
          {extra}
        </div>
      )}
    </div>
  );
}

export interface SongRowProps { song: Song; index?: number; context: Song[]; contextIndex: number; source: string; showArtwork?: boolean; menuExtra?: ReactNode; trailing?: ReactNode }
export function SongRow({ song, index, context, contextIndex, source, showArtwork = true, menuExtra, trailing }: SongRowProps) {
  const { queue, index: qi, playing, playQueue, togglePlay } = usePlayer();
  const active = queue[qi]?.id === song.id;
  const [picker, setPicker] = useState(false);
  const activate = () => (active ? togglePlay() : playQueue(context, contextIndex, source));
  return (
    <div role="listitem" aria-current={active || undefined} onDoubleClick={() => playQueue(context, contextIndex, source)}
      className={cn('group grid grid-cols-[2rem_1fr_auto] items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-surface2 md:grid-cols-[2rem_1fr_minmax(0,1fr)_auto]', active && 'bg-surface2')}>
      <button onClick={activate} aria-label={`${index && !(active && playing) ? `${index}, ` : ''}${active && playing ? 'Pause' : 'Play'} ${song.title}`} className="grid size-8 place-items-center rounded-full text-muted group-hover:text-ink">
        {active && playing ? <Icon name="pause" size={16} /> : <span className="text-sm tabular-nums group-hover:hidden">{index ?? ''}</span>}
        <span className={cn('hidden group-hover:block', active && playing && '!hidden')}><Icon name="play" size={16} /></span>
        {!index && !(active && playing) && <span className="group-hover:hidden"><Icon name="play" size={16} /></span>}
      </button>
      <div className="flex min-w-0 items-center gap-3">
        {showArtwork && <div className="size-10 shrink-0"><Cover id={song.id} src={song.coverUrl} title={song.title} className="!rounded-lg" /></div>}
        <div className="min-w-0">
          <p className={cn('truncate font-medium', active && 'text-brand')}>{song.title}{song.explicit && <span className="ml-2 rounded bg-surface2 px-1 text-[10px] font-bold text-muted">E</span>}{song.premiumOnly && <span className="ml-2 rounded brand-gradient px-1 text-[10px] font-bold text-onbrand">PREMIUM</span>}</p>
          <p className="truncate text-sm text-muted">{song.artist ? <Link to={`/artist/${song.artist.id}`} className="hover:text-ink hover:underline">{song.artist.name}</Link> : 'Unknown artist'}</p>
        </div>
      </div>
      <p className="hidden truncate text-sm text-muted md:block">{song.album ? <Link to={`/album/${song.album.id}`} className="hover:text-ink hover:underline">{song.album.title}</Link> : ''}</p>
      <div className="flex items-center gap-1">
        <LikeButton song={song} className="md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100 data-[liked=true]:opacity-100" />
        <span className="hidden w-10 text-right text-sm tabular-nums text-muted sm:block">{fmtTime(song.durationSec)}</span>
        {trailing}
        <Menu song={song} onAddToPlaylist={() => setPicker(true)} extra={menuExtra} />
      </div>
      {picker && <AddToPlaylistModal songs={[song]} open onClose={() => setPicker(false)} />}
    </div>
  );
}

export function SongList({ songs, source, numbered = false, showArtwork = true }: { songs: Song[]; source: string; numbered?: boolean; showArtwork?: boolean }) {
  return (
    <div role="list" aria-label="Songs" className="space-y-0.5">
      {songs.map((s, i) => <SongRow key={`${s.id}-${i}`} song={s} index={numbered ? i + 1 : undefined} context={songs} contextIndex={i} source={source} showArtwork={showArtwork} />)}
    </div>
  );
}
