import { get, send, toApiError } from '@/lib/api';
import { ApiError } from '@/lib/api';
import { toast } from '@/components/ui';
import { useAuth } from '@/auth/store';
import { usePlayer } from './store';

/** One shared <audio> element. Streaming is via short-lived signed URLs, so the browser does range requests itself. */
export const audio = new Audio();
audio.preload = 'auto';
// E2E builds expose the element so browser tests can assert real playback; compiled out otherwise.
if (import.meta.env.VITE_E2E === 'true') (window as unknown as { __audio: HTMLAudioElement }).__audio = audio;

let started = false;
let loadedFor = '';
let remints = 0;
/** listening bookkeeping for the track currently loaded */
let track: { id: string; listened: number; lastTick: number; startedAt: number; reported: boolean } | null = null;

const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

async function report(ended: boolean) {
  const t = track;
  if (!t || t.reported || t.listened < 1 || !useAuth.getState().accessToken) return;
  t.reported = true;
  const s = usePlayer.getState();
  const song = s.queue.find((x) => x.id === t.id);
  try {
    await send('post', '/history', {
      songId: t.id,
      listenedSec: Math.round(t.listened),
      completed: ended,
      skipped: !ended && t.listened < 30,
      positionSec: Math.round(audio.currentTime || 0),
      source: (['home', 'search', 'playlist', 'album', 'artist', 'room', 'radio', 'recommendation'] as const).find((x) => s.source.startsWith(x)) ?? 'home',
      clientEventId: uuid(),
    });
  } catch (e) {
    if (song) console.debug('history report failed', toApiError(e).code); // never interrupt playback for analytics
  }
}

async function loadCurrent(): Promise<void> {
  const s = usePlayer.getState();
  const song = s.queue[s.index];
  if (!song) {
    audio.pause();
    audio.removeAttribute('src');
    loadedFor = '';
    return;
  }
  void report(false);
  // A load caused by the user pressing Next counts as a skip (free plans have an hourly allowance, enforced by the server).
  const skipFrom = s.skipFrom;
  usePlayer.setState({ loading: true, skipFrom: null });
  try {
    const { data } = await get<{ url: string; expiresAt: string; skipsRemaining?: number | null }>(`/songs/${song.id}/stream-url`, skipFrom !== null ? { reason: 'skip' } : undefined);
    if (typeof data.skipsRemaining === 'number' && data.skipsRemaining <= 1) toast.info(data.skipsRemaining === 0 ? 'That was your last skip this hour.' : '1 skip left this hour.');
    // the user may have changed track while we waited for the URL
    if (usePlayer.getState().queue[usePlayer.getState().index]?.id !== song.id) return;
    loadedFor = song.id;
    remints = 0;
    audio.src = data.url;
    audio.playbackRate = s.speed;
    const resume = usePlayer.getState().resumeAt;
    if (resume > 0) audio.currentTime = resume;
    track = { id: song.id, listened: 0, lastTick: audio.currentTime, startedAt: Date.now(), reported: false };
    if (usePlayer.getState().playing) await audio.play();
  } catch (e) {
    const err = toApiError(e);
    if (err.code === 'SKIP_LIMIT_REACHED' && skipFrom !== null) {
      // Refused: stay on the track that is already playing instead of going silent.
      usePlayer.setState({ index: skipFrom, loading: false, skipFrom: null });
      toast.info("You've used all your skips for this hour. Upgrade to Premium for unlimited skips.");
      return;
    }
    usePlayer.setState({ playing: false, loading: false });
    if (err.code === 'FORBIDDEN' || err.status === 403) toast.error('This track requires a Premium plan.');
    else if (err.status === 404) toast.error('This track is no longer available.');
    else if (!(e instanceof DOMException)) toast.error(err.message);
  }
}

/** Signed URLs expire (5 min). If the element errors mid-track, mint a fresh one and resume where we were. */
async function remint() {
  const s = usePlayer.getState();
  const song = s.queue[s.index];
  if (!song || remints >= 2) {
    usePlayer.setState({ playing: false, loading: false });
    toast.error('Playback failed. Please try again.');
    return;
  }
  remints++;
  const at = audio.currentTime;
  try {
    const { data } = await get<{ url: string }>(`/songs/${song.id}/stream-url`);
    audio.src = data.url;
    audio.currentTime = at;
    if (usePlayer.getState().playing) await audio.play();
  } catch (e) {
    if (!(e instanceof ApiError) || e.status !== 401) toast.error('Playback failed. Please try again.');
    usePlayer.setState({ playing: false });
  }
}

function setupMediaSession() {
  if (!('mediaSession' in navigator)) return;
  const ms = navigator.mediaSession;
  ms.setActionHandler('play', () => usePlayer.getState().setPlaying(true));
  ms.setActionHandler('pause', () => usePlayer.getState().setPlaying(false));
  ms.setActionHandler('previoustrack', () => usePlayer.getState().prev());
  ms.setActionHandler('nexttrack', () => usePlayer.getState().next());
  ms.setActionHandler('seekto', (d) => d.seekTime != null && usePlayer.getState().seek(d.seekTime));
}
function updateMediaSession() {
  if (!('mediaSession' in navigator)) return;
  const s = usePlayer.getState();
  const song = s.queue[s.index];
  if (!song) return;
  navigator.mediaSession.metadata = new MediaMetadata({ title: song.title, artist: song.artist?.name ?? '', album: song.album?.title ?? '', artwork: song.coverUrl ? [{ src: song.coverUrl, sizes: '512x512' }] : [] });
}

export function startEngine() {
  if (started) return;
  started = true;
  setupMediaSession();

  audio.addEventListener('timeupdate', () => {
    const t = audio.currentTime;
    if (track && !audio.paused) {
      const d = t - track.lastTick;
      if (d > 0 && d < 2) track.listened += d / (audio.playbackRate || 1); // ignore seeks
    }
    if (track) track.lastTick = t;
    usePlayer.setState({ position: t, duration: Number.isFinite(audio.duration) ? audio.duration : usePlayer.getState().duration });
  });
  audio.addEventListener('playing', () => usePlayer.setState({ loading: false }));
  audio.addEventListener('waiting', () => usePlayer.setState({ loading: true }));
  audio.addEventListener('canplay', () => usePlayer.setState({ loading: false }));
  audio.addEventListener('ended', () => { void report(true); usePlayer.getState().next(true); });
  audio.addEventListener('error', () => void remint());

  let last = usePlayer.getState();
  usePlayer.subscribe((s) => {
    // Snapshot-and-advance FIRST: side effects below call setState, which re-enters this subscriber.
    // If `last` were updated at the end, the re-entrant call would see a stale loadToken and recurse forever.
    const prev = last;
    last = s;
    const cur = s.queue[s.index];
    const tokenChanged = s.loadToken !== prev.loadToken;
    if (tokenChanged) {
      updateMediaSession();
      if (s.repeat === 'one' && cur && loadedFor === cur.id && s.seekTo === 0 && audio.src) {
        void report(true);
        audio.currentTime = 0;
        track = { id: cur.id, listened: 0, lastTick: 0, startedAt: Date.now(), reported: false };
        void audio.play();
      } else void loadCurrent();
    }
    if (s.playing !== prev.playing && audio.src) {
      if (s.playing) void audio.play().catch(() => usePlayer.setState({ playing: false }));
      else audio.pause();
    }
    if (s.seekTo !== null && s.seekTo !== prev.seekTo) {
      if (audio.src) audio.currentTime = s.seekTo;
      usePlayer.setState({ seekTo: null });
    }
    if (s.volume !== prev.volume || s.muted !== prev.muted) {
      audio.volume = s.volume;
      audio.muted = s.muted;
    }
    if (s.speed !== prev.speed) audio.playbackRate = s.speed;
    // restored-but-idle session: first Play must load the source
    if (!tokenChanged && s.playing && !prev.playing && !audio.src && cur) void loadCurrent();
  });
  const s0 = usePlayer.getState();
  audio.volume = s0.volume;
  audio.playbackRate = s0.speed;
  updateMediaSession();
  window.addEventListener('pagehide', () => void report(false));
  window.addEventListener('beforeunload', () => void report(false));
}

/** Stop everything (sign-out) so a new account never inherits the previous queue or stream. */
export function resetPlayback() {
  void report(false);
  audio.pause();
  audio.removeAttribute('src');
  loadedFor = '';
  track = null;
  usePlayer.getState().clear();
  try { localStorage.removeItem('sw.player.v1'); } catch { /* ignore */ }
}
