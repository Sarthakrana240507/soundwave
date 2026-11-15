import { beforeEach, describe, expect, it } from 'vitest';
import type { Song } from '@/api/types';
import { shuffled, usePlayer } from '@/player/store';

const song = (n: number): Song => ({ id: `s${n}`, title: `Song ${n}`, artist: null, album: null, trackNumber: n, genreIds: [], durationSec: 100 + n, coverUrl: null, explicit: false, premiumOnly: false, license: 'CC0', playCount: 0, likeCount: 0, status: 'approved', releasedAt: '2025-01-01' });
const five = [1, 2, 3, 4, 5].map(song);
const s = () => usePlayer.getState();
const ids = () => s().queue.map((x) => x.id);

beforeEach(() => { s().clear(); usePlayer.setState({ shuffle: false, repeat: 'off', speed: 1, volume: 0.8 }); });

describe('player queue', () => {
  it('starts playback at the chosen index', () => {
    s().playQueue(five, 2, 'album x');
    expect(s()).toMatchObject({ index: 2, playing: true, source: 'album x', duration: 103 });
  });

  it('next/prev move through the queue and restart the track if past 3s', () => {
    s().playQueue(five, 0);
    s().next();
    expect(s().index).toBe(1);
    usePlayer.setState({ position: 10 });
    s().prev();
    expect(s().index).toBe(1); // restarted, not skipped back
    expect(s().seekTo).toBe(0);
    usePlayer.setState({ position: 1 });
    s().prev();
    expect(s().index).toBe(0);
  });

  it('repeat off stops at the end on auto-advance; repeat all wraps; repeat one holds the index', () => {
    s().playQueue(five, 4);
    s().next(true);
    expect(s()).toMatchObject({ index: 4, playing: false });
    usePlayer.setState({ repeat: 'all', playing: true });
    s().next(true);
    expect(s()).toMatchObject({ index: 0, playing: true });
    usePlayer.setState({ repeat: 'one', index: 2 });
    const token = s().loadToken;
    s().next(true);
    expect(s().index).toBe(2);
    expect(s().loadToken).toBe(token + 1); // tells the engine to replay
  });

  it('manual next on the last track wraps to the start', () => {
    s().playQueue(five, 4);
    s().next(false);
    expect(s().index).toBe(0);
  });

  it('cycles repeat modes off -> all -> one -> off', () => {
    const seen = [s().repeat];
    for (let i = 0; i < 3; i++) { s().cycleRepeat(); seen.push(s().repeat); }
    expect(seen).toEqual(['off', 'all', 'one', 'off']);
  });
});

describe('shuffle', () => {
  it('keeps the current song first, shuffles the rest, and restores order when turned off', () => {
    s().playQueue(five, 2);
    s().toggleShuffle();
    expect(s().queue[0]!.id).toBe('s3');
    expect(s().index).toBe(0);
    expect(ids().sort()).toEqual(['s1', 's2', 's3', 's4', 's5']);
    s().toggleShuffle();
    expect(ids()).toEqual(['s1', 's2', 's3', 's4', 's5']);
    expect(s().queue[s().index]!.id).toBe('s3'); // still on the same song
  });

  it('starting playback while shuffle is on begins with the chosen track', () => {
    usePlayer.setState({ shuffle: true });
    s().playQueue(five, 3);
    expect(s().queue[0]!.id).toBe('s4');
    expect(s().original).toHaveLength(5);
  });

  it('shuffled() is a permutation and deterministic for a seeded rng', () => {
    let seed = 1;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const a = shuffled([1, 2, 3, 4, 5, 6], rnd);
    expect([...a].sort()).toEqual([1, 2, 3, 4, 5, 6]);
    seed = 1;
    expect(shuffled([1, 2, 3, 4, 5, 6], rnd)).toEqual(a);
  });
});

describe('queue editing', () => {
  it('enqueue appends; play-next inserts after the current track', () => {
    s().playQueue(five.slice(0, 3), 0);
    s().enqueue(song(9));
    s().enqueue(song(8), true);
    expect(ids()).toEqual(['s1', 's8', 's2', 's3', 's9']);
  });
  it('enqueue on an empty queue starts playing', () => {
    s().enqueue(song(1));
    expect(s()).toMatchObject({ playing: true });
    expect(ids()).toEqual(['s1']);
  });
  it('removeAt keeps the current track current and ignores removing it', () => {
    s().playQueue(five, 2);
    s().removeAt(0);
    expect(s().queue[s().index]!.id).toBe('s3');
    s().removeAt(s().index);
    expect(s().queue).toHaveLength(4);
  });
  it('clamps volume and exposes seek', () => {
    s().setVolume(5);
    expect(s().volume).toBe(1);
    s().setVolume(-1);
    expect(s().volume).toBe(0);
    s().playQueue(five, 0);
    s().seek(42);
    expect(s().seekTo).toBe(42);
  });
});
