import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useSongDetail } from '@/api/hooks';
import { Icon } from '@/components/icons';
import { LikeButton } from '@/components/songs';
import { Cover, IconButton } from '@/components/ui';
import { cn } from '@/lib/cn';
import { fmtTime } from '@/lib/format';
import { usePlayer } from './store';

const SPEEDS = [0.75, 1, 1.25, 1.5, 2];

function Seek({ className }: { className?: string }) {
  const { position, duration, seek } = usePlayer();
  const [drag, setDrag] = useState<number | null>(null);
  const max = duration || 1;
  return (
    <div className={cn('flex w-full items-center gap-2 text-xs tabular-nums text-muted', className)}>
      <span className="w-9 text-right">{fmtTime(drag ?? position)}</span>
      <input type="range" aria-label="Seek" min={0} max={max} step={0.5} value={Math.min(drag ?? position, max)} disabled={!duration}
        onChange={(e) => setDrag(Number(e.target.value))}
        onPointerUp={() => { if (drag !== null) seek(drag); setDrag(null); }}
        onKeyUp={() => { if (drag !== null) seek(drag); setDrag(null); }}
        onBlur={() => { if (drag !== null) { seek(drag); setDrag(null); } }}
        aria-valuetext={`${fmtTime(position)} of ${fmtTime(duration)}`} className="h-1 min-w-0 flex-1 cursor-pointer" />
      <span className="w-9">{fmtTime(duration)}</span>
    </div>
  );
}

export function Controls({ big = false }: { big?: boolean }) {
  const p = usePlayer();
  const sz = big ? 28 : 20;
  return (
    <div className="flex items-center justify-center gap-1 sm:gap-2">
      <IconButton label={p.shuffle ? 'Disable shuffle' : 'Enable shuffle'} aria-pressed={p.shuffle} onClick={p.toggleShuffle} className={cn('hidden sm:inline-flex', p.shuffle && 'text-brand')}><Icon name="shuffle" size={sz - 2} /></IconButton>
      <IconButton label="Previous" onClick={p.prev} disabled={!p.queue.length}><Icon name="prev" size={sz} /></IconButton>
      <button onClick={p.togglePlay} disabled={!p.queue.length} aria-label={p.playing ? 'Pause' : 'Play'} className={cn('brand-gradient grid place-items-center rounded-full text-onbrand transition hover:scale-105 disabled:opacity-40', big ? 'size-16' : 'size-10')}>
        {p.loading && p.playing ? <span className="size-5 animate-spin rounded-full border-2 border-current border-t-transparent" aria-label="Loading" /> : <Icon name={p.playing ? 'pause' : 'play'} size={big ? 28 : 20} />}
      </button>
      <IconButton label="Next" onClick={() => p.next()} disabled={!p.queue.length}><Icon name="next" size={sz} /></IconButton>
      <IconButton label={`Repeat: ${p.repeat}`} aria-pressed={p.repeat !== 'off'} onClick={p.cycleRepeat} className={cn('relative hidden sm:inline-flex', p.repeat !== 'off' && 'text-brand')}>
        <Icon name="repeat" size={sz - 2} />{p.repeat === 'one' && <span className="absolute -right-0.5 -top-0.5 text-[10px] font-black">1</span>}
      </IconButton>
    </div>
  );
}

export function PlayerBar() {
  const p = usePlayer();
  const song = p.queue[p.index];
  if (!song) return null;
  return (
    <div className="glass fixed inset-x-0 bottom-14 z-40 border-t border-line px-3 py-2 md:bottom-0 md:px-4" role="region" aria-label="Player">
      <div className="mx-auto grid max-w-screen-2xl grid-cols-[1fr_auto] items-center gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1fr)]">
        <button className="flex min-w-0 items-center gap-3 text-left" onClick={() => p.setFull(true)} aria-label={`Open full screen player for ${song.title}`}>
          <div className="size-12 shrink-0"><Cover id={song.id} src={song.coverUrl ?? song.album?.coverUrl} title={song.title} /></div>
          <div className="min-w-0"><p className="truncate text-sm font-semibold">{song.title}</p><p className="truncate text-xs text-muted">{song.artist?.name}</p></div>
        </button>
        <div className="flex flex-col gap-1">
          <Controls />
          <Seek className="hidden md:flex" />
        </div>
        <div className="hidden items-center justify-end gap-1 md:flex">
          <LikeButton song={song} />
          <label className="sr-only" htmlFor="speed">Playback speed</label>
          <select id="speed" value={p.speed} onChange={(e) => p.setSpeed(Number(e.target.value))} className="rounded-lg border border-line bg-surface2 px-1.5 py-1 text-xs">{SPEEDS.map((s) => <option key={s} value={s}>{s}×</option>)}</select>
          <IconButton label={p.muted ? 'Unmute' : 'Mute'} onClick={p.toggleMute}><Icon name={p.muted || p.volume === 0 ? 'mute' : 'volume'} /></IconButton>
          <input type="range" aria-label="Volume" min={0} max={1} step={0.02} value={p.muted ? 0 : p.volume} onChange={(e) => p.setVolume(Number(e.target.value))} className="w-24" />
          <IconButton label="Queue" aria-pressed={p.queueOpen} onClick={() => p.setQueueOpen(!p.queueOpen)} className={cn(p.queueOpen && 'text-brand')}><Icon name="queue" /></IconButton>
        </div>
      </div>
      <div className="mt-1 md:hidden"><Seek /></div>
    </div>
  );
}

export function QueuePanel({ onClose }: { onClose: () => void }) {
  const { queue, index, jump, removeAt, clear } = usePlayer();
  return (
    <aside aria-label="Queue" className="glass fixed bottom-28 right-0 top-0 z-50 flex w-full max-w-sm flex-col border-l border-line p-4 md:bottom-20">
      <div className="mb-3 flex items-center justify-between"><h2 className="text-lg font-bold">Queue</h2><div className="flex gap-1"><button className="text-sm text-muted hover:text-ink" onClick={clear}>Clear</button><IconButton label="Close queue" onClick={onClose}><Icon name="close" /></IconButton></div></div>
      {queue.length === 0 ? <p className="py-10 text-center text-sm text-muted">Nothing queued.</p> : (
        <ol className="scroll-y flex-1 space-y-1">
          {queue.map((s, i) => (
            <li key={`${s.id}-${i}`} className={cn('flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-surface2', i === index && 'bg-surface2')}>
              <button className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={() => jump(i)} aria-label={`Play ${s.title}`}>
                <span className="w-5 text-center text-xs text-muted">{i === index ? '▶' : i + 1}</span>
                <span className="min-w-0"><span className={cn('block truncate text-sm font-medium', i === index && 'text-brand')}>{s.title}</span><span className="block truncate text-xs text-muted">{s.artist?.name}</span></span>
              </button>
              {i !== index && <IconButton label={`Remove ${s.title} from queue`} onClick={() => removeAt(i)}><Icon name="close" size={14} /></IconButton>}
            </li>
          ))}
        </ol>
      )}
    </aside>
  );
}

function Lyrics({ songId }: { songId: string }) {
  const q = useSongDetail(songId);
  const position = usePlayer((s) => s.position);
  const lines = q.data?.lyrics ?? [];
  const active = lines.reduce((a, l, i) => (l.timeMs <= position * 1000 ? i : a), -1);
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => { ref.current?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }, [active]);
  if (q.isLoading) return <p className="text-sm text-muted">Loading lyrics…</p>;
  if (q.isError) return <p className="text-sm text-muted">Couldn't load lyrics.</p>;
  if (!lines.length) return <p className="text-sm text-muted">No lyrics for this track.</p>;
  return <div className="space-y-3 py-24" aria-label="Lyrics">{lines.map((l, i) => <p key={i} ref={i === active ? ref : undefined} aria-current={i === active} className={cn('text-2xl font-bold transition', i === active ? 'text-ink' : 'text-muted/60')}>{l.text}</p>)}</div>;
}

export function FullPlayer() {
  const p = usePlayer();
  const [tab, setTab] = useState<'art' | 'lyrics'>('art');
  const song = p.queue[p.index];
  useEffect(() => {
    if (!p.fullOpen) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && p.setFull(false);
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [p.fullOpen, p]);
  if (!p.fullOpen || !song) return null;
  return (
    <div role="dialog" aria-modal="true" aria-label="Now playing" className="fixed inset-0 z-50 flex flex-col bg-bg p-4 md:p-8">
      <div className="mx-auto flex w-full max-w-5xl items-center justify-between">
        <IconButton label="Close player" onClick={() => p.setFull(false)}><Icon name="chevronDown" /></IconButton>
        <p className="text-xs uppercase tracking-widest text-muted">{p.source ? `Playing from ${p.source}` : 'Now playing'}</p>
        <div className="flex gap-1">
          <IconButton label="Show lyrics" aria-pressed={tab === 'lyrics'} className={cn(tab === 'lyrics' && 'text-brand')} onClick={() => setTab(tab === 'lyrics' ? 'art' : 'lyrics')}><Icon name="lyrics" /></IconButton>
          <IconButton label="Queue" onClick={() => p.setQueueOpen(!p.queueOpen)}><Icon name="queue" /></IconButton>
        </div>
      </div>
      <div className="mx-auto flex min-h-0 w-full max-w-md flex-1 flex-col justify-center gap-6">
        {tab === 'art' ? <Cover id={song.id} src={song.coverUrl ?? song.album?.coverUrl} title={song.title} className="shadow-2xl" /> : <div className="scroll-y min-h-0 flex-1"><Lyrics songId={song.id} /></div>}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0"><h2 className="truncate text-2xl font-bold">{song.title}</h2><p className="truncate text-muted">{song.artist && <Link to={`/artist/${song.artist.id}`} onClick={() => p.setFull(false)} className="hover:underline">{song.artist.name}</Link>}</p></div>
          <LikeButton song={song} />
        </div>
        <Seek />
        <Controls big />
        <div className="flex items-center justify-between text-sm text-muted">
          <label className="flex items-center gap-2">Speed <select value={p.speed} onChange={(e) => p.setSpeed(Number(e.target.value))} className="rounded-lg border border-line bg-surface2 px-2 py-1">{SPEEDS.map((s) => <option key={s} value={s}>{s}×</option>)}</select></label>
          <label className="flex items-center gap-2"><Icon name="volume" /><input type="range" aria-label="Volume" min={0} max={1} step={0.02} value={p.muted ? 0 : p.volume} onChange={(e) => p.setVolume(Number(e.target.value))} className="w-28" /></label>
        </div>
      </div>
    </div>
  );
}
