import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { PublicUser, RoomSnapshot, Song } from '@/api/types';
import { Icon } from '@/components/icons';
import { Avatar, Button, EmptyState, ErrorState, IconButton, Modal, Section, Skeleton, toast } from '@/components/ui';
import { useAuth } from '@/auth/store';
import { get, send, toApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { fmtTime } from '@/lib/format';
import { emitAck, getSocket } from '@/lib/socket';
import { usePlayer } from '@/player/store';

const DRIFT_MS = 750;

/** Estimate serverTime - clientTime using the lowest-RTT of a few pings (NTP-style, good to tens of ms). */
async function measureOffset(): Promise<number> {
  let best = { rtt: Infinity, offset: 0 };
  for (let i = 0; i < 5; i++) {
    const t0 = Date.now();
    const { serverTime } = await emitAck<{ serverTime: number }>('time:sync');
    const t1 = Date.now();
    const rtt = t1 - t0;
    if (rtt < best.rtt) best = { rtt, offset: serverTime + rtt / 2 - t1 };
  }
  return best.offset;
}

function AddSong({ code, onClose }: { code: string; onClose: () => void }) {
  const [term, setTerm] = useState('');
  const [deb, setDeb] = useState('');
  useEffect(() => { const t = setTimeout(() => setDeb(term.trim()), 300); return () => clearTimeout(t); }, [term]);
  const res = useQuery({ queryKey: ['room-song-search', deb], enabled: deb.length > 0, queryFn: async () => (await get<{ songs: Song[] }>('/search', { q: deb, type: 'song', limit: 8 })).data.songs });
  const add = async (s: Song) => { try { await emitAck('queue:add', { code, songId: s.id }); toast.ok(`Queued “${s.title}”`); } catch (e) { toast.error((e as Error).message); } };
  return (
    <Modal open onClose={onClose} title="Add to room queue">
      <input autoFocus value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search songs" aria-label="Search songs" className="mb-3 w-full rounded-xl border border-line bg-surface2 px-3 py-2 text-sm" />
      <ul className="max-h-72 space-y-1 overflow-auto">{(res.data ?? []).map((s) => <li key={s.id}><button onClick={() => void add(s)} className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left hover:bg-surface2"><span className="truncate"><b>{s.title}</b> <span className="text-muted">{s.artist?.name}</span></span><Icon name="plus" size={16} /></button></li>)}{deb && res.data?.length === 0 && <li className="px-3 py-4 text-sm text-muted">No songs found.</li>}</ul>
    </Modal>
  );
}

function Invite({ code, onClose }: { code: string; onClose: () => void }) {
  const [term, setTerm] = useState('');
  const [deb, setDeb] = useState('');
  useEffect(() => { const t = setTimeout(() => setDeb(term.trim()), 300); return () => clearTimeout(t); }, [term]);
  const res = useQuery({ queryKey: ['room-invite-search', deb], enabled: deb.length > 1, queryFn: async () => (await get<{ users: PublicUser[] }>('/search', { q: deb, type: 'user', limit: 8 })).data.users });
  const invite = async (u: PublicUser) => { try { await send('post', `/rooms/${code}/invite`, { userId: u.id }); toast.ok(`Invited ${u.displayName}`); } catch (e) { toast.error(toApiError(e).message); } };
  return (
    <Modal open onClose={onClose} title="Invite people">
      <p className="mb-2 text-sm text-muted">Share the code <b className="font-mono tracking-widest text-ink">{code}</b> or invite someone directly.</p>
      <input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search people" aria-label="Search people" className="mb-3 w-full rounded-xl border border-line bg-surface2 px-3 py-2 text-sm" />
      <ul className="max-h-60 space-y-1 overflow-auto">{(res.data ?? []).map((u) => <li key={u.id}><button onClick={() => void invite(u)} className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-surface2"><Avatar name={u.displayName} src={u.avatarUrl} size={28} />{u.displayName}</button></li>)}</ul>
    </Modal>
  );
}

export default function RoomView() {
  const { code = '' } = useParams();
  const nav = useNavigate();
  const me = useAuth((s) => s.user)!;
  const [snap, setSnap] = useState<RoomSnapshot | null>(null);
  const [error, setError] = useState<{ code?: string; message: string } | null>(null);
  const [needsTap, setNeedsTap] = useState(false);
  const [pos, setPos] = useState(0);
  const [modal, setModal] = useState<'add' | 'invite' | null>(null);
  const [connected, setConnected] = useState(true);
  const offset = useRef(0);
  const revision = useRef(-1);
  const snapRef = useRef<RoomSnapshot | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const loadedSong = useRef<string | null>(null);
  const isHost = snap?.host.id === me.id;

  const serverNow = () => Date.now() + offset.current;
  const targetMs = useCallback((s: RoomSnapshot) => (s.playback.isPlaying ? s.playback.positionMs + Math.max(0, serverNow() - new Date(s.playback.updatedAtServer).getTime()) : s.playback.positionMs), []);

  /** Make the local <audio> match the authoritative server state. */
  const apply = useCallback(async (s: RoomSnapshot) => {
    if (s.playback.revision < revision.current) return; // stale/out-of-order broadcast
    revision.current = s.playback.revision;
    snapRef.current = s;
    setSnap(s);
    const a = audioRef.current!;
    const song = s.playback.song;
    if (!song) { a.pause(); a.removeAttribute('src'); loadedSong.current = null; return; }
    if (loadedSong.current !== song.id) {
      loadedSong.current = song.id;
      try {
        const { data } = await get<{ url: string }>(`/songs/${song.id}/stream-url`);
        a.src = data.url;
      } catch (e) { toast.error(toApiError(e).message); loadedSong.current = null; return; }
    }
    const want = targetMs(s) / 1000;
    if (Math.abs(a.currentTime - want) * 1000 > DRIFT_MS || a.paused !== !s.playback.isPlaying) a.currentTime = want;
    if (s.playback.isPlaying) a.play().then(() => setNeedsTap(false)).catch(() => setNeedsTap(true));
    else a.pause();
  }, [targetMs]);

  // connect, join, and keep joined across reconnects
  useEffect(() => {
    usePlayer.getState().setPlaying(false); // the room owns audio while we're here
    const s = getSocket();
    let cancelled = false;
    const join = async () => {
      try {
        offset.current = await measureOffset();
        const r = await emitAck<RoomSnapshot>('room:join', { code });
        if (!cancelled) { setError(null); revision.current = -1; await apply(r); }
      } catch (e) { if (!cancelled) setError({ code: (e as { code?: string }).code, message: (e as Error).message }); }
    };
    const onState = (st: RoomSnapshot) => void apply(st);
    const onParts = (p: RoomSnapshot['participants']) => setSnap((cur) => (cur ? { ...cur, participants: p } : cur));
    const onClosed = () => { toast.info('The host closed the room.'); nav('/rooms', { replace: true }); };
    const onConnect = () => { setConnected(true); void join(); };
    const onDisconnect = () => setConnected(false);
    s.on('room:state', onState); s.on('room:participants', onParts); s.on('room:closed', onClosed); s.on('connect', onConnect); s.on('disconnect', onDisconnect);
    if (s.connected) void join();
    const audioEl = audioRef.current;
    return () => {
      cancelled = true;
      s.off('room:state', onState); s.off('room:participants', onParts); s.off('room:closed', onClosed); s.off('connect', onConnect); s.off('disconnect', onDisconnect);
      audioEl?.pause();
    };
  }, [code, apply, nav]);

  // UI clock + drift correction (the server is the clock; we nudge the element back when it wanders)
  useEffect(() => {
    const t = setInterval(() => {
      const a = audioRef.current;
      const s = snapRef.current;
      if (!a || !s) return;
      setPos(a.currentTime * 1000);
      if (s.playback.isPlaying && !a.paused && Math.abs(a.currentTime * 1000 - targetMs(s)) > DRIFT_MS * 2) a.currentTime = targetMs(s) / 1000;
    }, 500);
    return () => clearInterval(t);
  }, [targetMs]);

  const control = async (body: object) => { try { await emitAck('playback:control', { code, ...body }); } catch (e) { toast.error((e as Error).message); } };
  const leave = async () => { try { await emitAck('room:leave', { code }); } finally { nav('/rooms', { replace: true }); } };
  const closeRoom = async () => { try { await send('delete', `/rooms/${code}`); } catch (e) { toast.error(toApiError(e).message); } };
  const durationMs = (snap?.playback.song?.durationSec ?? 0) * 1000;
  const online = useMemo(() => snap?.participants.filter((p) => p.online) ?? [], [snap]);

  if (error) {
    return (
      <div className="mx-auto max-w-md pt-10">
        {error.code === 'NOT_FOUND' ? <EmptyState title="Room not found" body="Check the code and try again." action={<Link to="/rooms"><Button>Back to rooms</Button></Link>} />
          : error.code === 'ROOM_CLOSED' ? <EmptyState title="This room has ended" action={<Link to="/rooms"><Button>Back to rooms</Button></Link>} />
          : error.code === 'ROOM_FULL' ? <EmptyState title="This room is full" action={<Link to="/rooms"><Button>Back to rooms</Button></Link>} />
          : <ErrorState error={new Error(error.message)} onRetry={() => { setError(null); window.location.reload(); }} />}
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-screen-md space-y-6 pt-2">
      <audio ref={audioRef} onEnded={() => { if (isHost) void control({ action: 'next' }); }} onError={() => snapRef.current && void apply({ ...snapRef.current, playback: { ...snapRef.current.playback, revision: revision.current } })} />
      {!snap ? <div className="space-y-4"><Skeleton className="h-10 w-1/2" /><Skeleton className="h-40 w-full" /></div> : (
        <>
          <header className="flex flex-wrap items-start justify-between gap-3">
            <div><p className="text-xs font-bold uppercase tracking-widest text-muted">Listening room · host {snap.host.displayName}</p><h1 className="text-3xl font-black tracking-tight">{snap.name}</h1>
              <p className="mt-1 text-sm text-muted">Code <button className="rounded bg-surface2 px-2 py-0.5 font-mono tracking-widest text-ink" onClick={() => { void navigator.clipboard.writeText(code); toast.ok('Code copied'); }} aria-label={`Copy room code ${code}`}>{code}</button> · {online.length} listening {!connected && <span className="text-danger">· reconnecting…</span>}</p></div>
            <div className="flex gap-2">{isHost && <Button variant="secondary" size="sm" onClick={() => setModal('invite')}>Invite</Button>}<Button variant="secondary" size="sm" onClick={() => void leave()}>Leave</Button>{isHost && <Button variant="danger" size="sm" onClick={() => void closeRoom()}>Close room</Button>}</div>
          </header>

          <section aria-label="Now playing" className="rounded-3xl border border-line bg-surface p-5">
            {snap.playback.song ? (
              <div className="space-y-4">
                <div><p className="text-xl font-bold">{snap.playback.song.title}</p><p className="text-muted">{snap.playback.song.artist}</p></div>
                <div className="flex items-center gap-3 text-xs tabular-nums text-muted">
                  <span className="w-9 text-right">{fmtTime(pos / 1000)}</span>
                  <input type="range" aria-label="Room position" min={0} max={durationMs || 1} value={Math.min(pos, durationMs)} disabled={!isHost} onChange={(e) => setPos(Number(e.target.value))} onPointerUp={(e) => isHost && void control({ action: 'seek', positionMs: Number((e.target as HTMLInputElement).value) })} onKeyUp={(e) => isHost && void control({ action: 'seek', positionMs: Number((e.target as HTMLInputElement).value) })} className="min-w-0 flex-1" />
                  <span className="w-9">{fmtTime(durationMs / 1000)}</span>
                </div>
              </div>
            ) : <p className="text-muted">Nothing playing yet. {isHost ? 'Add songs and press play.' : 'Waiting for the host.'}</p>}
            <div className="mt-4 flex items-center justify-center gap-3">
              {isHost ? (
                <>
                  <button onClick={() => void control({ action: snap.playback.isPlaying ? 'pause' : 'play', positionMs: Math.round((audioRef.current?.currentTime ?? 0) * 1000) })} aria-label={snap.playback.isPlaying ? 'Pause for everyone' : 'Play for everyone'} className="brand-gradient grid size-14 place-items-center rounded-full text-onbrand"><Icon name={snap.playback.isPlaying ? 'pause' : 'play'} size={26} /></button>
                  <IconButton label="Next track" onClick={() => void control({ action: 'next' })}><Icon name="next" /></IconButton>
                </>
              ) : <p className="text-sm text-muted">{snap.playback.isPlaying ? '▶ Playing in sync' : '⏸ Paused by host'}</p>}
              {needsTap && <Button onClick={() => { void audioRef.current?.play().then(() => setNeedsTap(false)); }}>Tap to join audio</Button>}
            </div>
          </section>

          <Section title={`Up next (${snap.queue.length})`} action={<Button size="sm" variant="secondary" onClick={() => setModal('add')}>Add song</Button>}>
            {snap.queue.length === 0 ? <EmptyState title="The queue is empty" body="Anyone in the room can add songs." /> : (
              <ol className="space-y-1">{snap.queue.map((q) => (
                <li key={`${q.index}-${q.song?.id}`} className="flex items-center justify-between rounded-xl bg-surface px-4 py-2.5">
                  <span className="min-w-0"><span className="mr-3 text-muted">{q.index + 1}</span><b>{q.song?.title ?? 'Unavailable'}</b> <span className="text-muted">{q.song?.artist}</span></span>
                  {(isHost || q.addedBy === me.id) && <IconButton label={`Remove ${q.song?.title ?? 'item'}`} onClick={() => void emitAck('queue:remove', { code, index: q.index }).catch((e: Error) => toast.error(e.message))}><Icon name="close" size={16} /></IconButton>}
                </li>
              ))}</ol>
            )}
          </Section>

          <Section title="In the room">
            <ul className="flex flex-wrap gap-3">{snap.participants.map((p) => <li key={p.userId} className={cn('flex items-center gap-2 rounded-full bg-surface py-1 pl-1 pr-3 text-sm', !p.online && 'opacity-50')}><Avatar name={p.displayName} src={p.avatarUrl} size={28} />{p.displayName}{p.role === 'host' && <span className="text-xs text-brand">host</span>}{!p.online && <span className="text-xs text-muted">away</span>}</li>)}</ul>
          </Section>
          {modal === 'add' && <AddSong code={code} onClose={() => setModal(null)} />}
          {modal === 'invite' && <Invite code={code} onClose={() => setModal(null)} />}
        </>
      )}
    </div>
  );
}
