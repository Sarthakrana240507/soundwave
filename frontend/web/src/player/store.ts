import { create } from 'zustand';
import type { Song } from '@/api/types';

export type Repeat = 'off' | 'all' | 'one';
interface PlayerState {
  queue: Song[];
  /** original (unshuffled) order, restored when shuffle is switched off */
  original: Song[] | null;
  index: number;
  playing: boolean;
  loading: boolean;
  position: number;
  duration: number;
  volume: number;
  muted: boolean;
  speed: number;
  shuffle: boolean;
  repeat: Repeat;
  source: string;
  fullOpen: boolean;
  queueOpen: boolean;
  /** bumped to tell the engine to (re)load the current track even if the index is unchanged */
  loadToken: number;
  /** Set when the user pressed Next: the index to return to if the server refuses the skip (free-plan hourly limit). */
  skipFrom: number | null;
  seekTo: number | null;
  /** position to resume at when the current track loads (restoration / "continue listening") */
  resumeAt: number;
}

interface PlayerActions {
  playQueue: (songs: Song[], startIndex?: number, source?: string, resumeAt?: number) => void;
  playNow: (song: Song) => void;
  togglePlay: () => void;
  setPlaying: (v: boolean) => void;
  next: (auto?: boolean) => void;
  prev: () => void;
  jump: (i: number) => void;
  seek: (sec: number) => void;
  setVolume: (v: number) => void;
  toggleMute: () => void;
  setSpeed: (s: number) => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  enqueue: (song: Song | Song[], next?: boolean) => void;
  removeAt: (i: number) => void;
  clear: () => void;
  patch: (p: Partial<PlayerState>) => void;
  setFull: (v: boolean) => void;
  setQueueOpen: (v: boolean) => void;
}

export const shuffled = <T,>(arr: T[], rnd: () => number = Math.random): T[] => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
};

const KEY = 'sw.player.v1';
const saved = (() => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<PlayerState> | null;
  } catch {
    return null;
  }
})();

export const usePlayer = create<PlayerState & PlayerActions>((set, get) => ({
  queue: saved?.queue ?? [],
  original: saved?.original ?? null,
  index: saved?.index ?? 0,
  playing: false, // never auto-resume on page load (browser policy + courtesy)
  loading: false,
  position: saved?.position ?? 0,
  duration: saved?.queue?.[saved.index ?? 0]?.durationSec ?? 0,
  volume: saved?.volume ?? 0.8,
  muted: false,
  speed: saved?.speed ?? 1,
  shuffle: saved?.shuffle ?? false,
  repeat: saved?.repeat ?? 'off',
  source: saved?.source ?? '',
  fullOpen: false,
  queueOpen: false,
  loadToken: 0,
  skipFrom: null,
  seekTo: null,
  resumeAt: saved?.position ?? 0,

  playQueue: (songs, startIndex = 0, source = '', resumeAt = 0) => {
    if (!songs.length) return;
    const s = get();
    if (s.shuffle) {
      const start = songs[startIndex]!;
      set({ queue: [start, ...shuffled(songs.filter((_, i) => i !== startIndex))], original: songs, index: 0 });
    } else set({ queue: songs, original: null, index: startIndex });
    set({ playing: true, source, position: 0, resumeAt, duration: songs[startIndex]!.durationSec, loadToken: s.loadToken + 1 });
  },
  playNow: (song) => get().playQueue([song], 0, ''),
  togglePlay: () => {
    const s = get();
    if (!s.queue.length) return;
    set({ playing: !s.playing });
  },
  setPlaying: (playing) => set({ playing }),
  next: (auto = false) => {
    const s = get();
    if (!s.queue.length) return;
    if (auto && s.repeat === 'one') return set({ seekTo: 0, playing: true, loadToken: s.loadToken + 1, resumeAt: 0 });
    const last = s.index >= s.queue.length - 1;
    if (last) {
      if (s.repeat === 'all' || !auto) return set({ skipFrom: auto ? null : s.index, index: 0, position: 0, resumeAt: 0, playing: s.repeat === 'all' || s.playing, loadToken: s.loadToken + 1, duration: s.queue[0]!.durationSec });
      return set({ playing: false, position: 0, seekTo: 0 });
    }
    set({ skipFrom: auto ? null : s.index, index: s.index + 1, position: 0, resumeAt: 0, playing: true, loadToken: s.loadToken + 1, duration: s.queue[s.index + 1]!.durationSec });
  },
  prev: () => {
    const s = get();
    if (s.position > 3 || s.index === 0) return set({ seekTo: 0, position: 0 });
    set({ index: s.index - 1, position: 0, resumeAt: 0, playing: true, loadToken: s.loadToken + 1, duration: s.queue[s.index - 1]!.durationSec });
  },
  jump: (i) => {
    const s = get();
    if (i < 0 || i >= s.queue.length) return;
    set({ index: i, position: 0, resumeAt: 0, playing: true, loadToken: s.loadToken + 1, duration: s.queue[i]!.durationSec });
  },
  seek: (sec) => set({ seekTo: Math.max(0, sec), position: Math.max(0, sec) }),
  setVolume: (volume) => set({ volume: Math.min(1, Math.max(0, volume)), muted: false }),
  toggleMute: () => set((s) => ({ muted: !s.muted })),
  setSpeed: (speed) => set({ speed }),
  toggleShuffle: () => {
    const s = get();
    const cur = s.queue[s.index];
    if (!cur) return set({ shuffle: !s.shuffle });
    if (!s.shuffle) {
      const rest = s.queue.filter((_, i) => i !== s.index);
      set({ shuffle: true, original: s.queue, queue: [cur, ...shuffled(rest)], index: 0 });
    } else {
      const orig = s.original ?? s.queue;
      set({ shuffle: false, queue: orig, original: null, index: Math.max(0, orig.findIndex((x) => x.id === cur.id)) });
    }
  },
  cycleRepeat: () => set((s) => ({ repeat: s.repeat === 'off' ? 'all' : s.repeat === 'all' ? 'one' : 'off' })),
  enqueue: (song, next = false) => {
    const list = Array.isArray(song) ? song : [song];
    const s = get();
    if (!s.queue.length) return get().playQueue(list, 0);
    const at = next ? s.index + 1 : s.queue.length;
    const queue = [...s.queue.slice(0, at), ...list, ...s.queue.slice(at)];
    set({ queue, original: s.original ? [...s.original, ...list] : null });
  },
  removeAt: (i) => {
    const s = get();
    if (i === s.index) return;
    const queue = s.queue.filter((_, k) => k !== i);
    set({ queue, index: i < s.index ? s.index - 1 : s.index, original: s.original ? s.original.filter((x) => x.id !== s.queue[i]!.id) : null });
  },
  clear: () => set({ queue: [], original: null, index: 0, playing: false, position: 0, duration: 0, loadToken: get().loadToken + 1 }),
  patch: (p) => set(p),
  setFull: (fullOpen) => set({ fullOpen }),
  setQueueOpen: (queueOpen) => set({ queueOpen }),
}));

/** Persist everything needed to restore the session (not transient flags). Position is saved at most every few seconds. */
let lastSave = 0;
usePlayer.subscribe((s) => {
  const now = Date.now();
  if (now - lastSave < 2500) return;
  lastSave = now;
  try {
    localStorage.setItem(KEY, JSON.stringify({ queue: s.queue, original: s.original, index: s.index, position: s.position, volume: s.volume, speed: s.speed, shuffle: s.shuffle, repeat: s.repeat, source: s.source }));
  } catch {
    /* storage may be unavailable (private mode); playback still works */
  }
});
export const currentSong = () => usePlayer.getState().queue[usePlayer.getState().index];
