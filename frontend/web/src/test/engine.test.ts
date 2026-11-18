import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Song } from '@/api/types';
import { ApiError } from '@/lib/api';

const getMock = vi.fn(async (url: string, _params?: object) => ({ success: true, data: { url: `http://x/${url}.wav`, expiresAt: '' } }));
vi.mock('@/lib/api', async (orig) => ({ ...(await orig<typeof import('@/lib/api')>()), get: (u: string, p?: object) => getMock(u, p), send: vi.fn(async () => ({ success: true, data: {} })) }));

import { audio, startEngine } from '@/player/engine';
import { usePlayer } from '@/player/store';

const song = (n: number): Song => ({ id: `s${n}`, title: `T${n}`, artist: null, album: null, trackNumber: n, genreIds: [], durationSec: 100, coverUrl: null, explicit: false, premiumOnly: false, license: 'CC0', playCount: 0, likeCount: 0, status: 'approved', releasedAt: '2025-01-01' });
const tick = () => new Promise((r) => setTimeout(r, 20));

beforeEach(() => { getMock.mockClear(); usePlayer.getState().clear(); });

describe('audio engine', () => {
  startEngine();

  it('requests a stream URL exactly once per track load (no re-entrant loop)', async () => {
    usePlayer.getState().playQueue([song(1), song(2)], 0, 'test');
    await tick();
    expect(getMock).toHaveBeenCalledTimes(1);
    expect(getMock).toHaveBeenCalledWith('/songs/s1/stream-url', undefined); // choosing a song is not a skip
    expect(audio.src).toContain('s1');
    expect(usePlayer.getState().loading).toBe(true); // set once by the loader, not toggled endlessly
  });

  it('loads the next track when skipping, again exactly once', async () => {
    usePlayer.getState().playQueue([song(1), song(2)], 0);
    await tick();
    getMock.mockClear();
    usePlayer.getState().next();
    await tick();
    expect(getMock).toHaveBeenCalledTimes(1);
    expect(getMock).toHaveBeenCalledWith('/songs/s2/stream-url', { reason: 'skip' }); // Next is a skip
  });

  it('a skip the server refuses (free-plan hourly limit) keeps the current track instead of going silent', async () => {
    usePlayer.getState().playQueue([song(1), song(2), song(3)], 0);
    await tick();
    getMock.mockImplementationOnce(async () => { throw new ApiError(429, 'SKIP_LIMIT_REACHED', 'You have used all 6 skips for this hour'); });
    usePlayer.getState().next();
    await tick();
    const st = usePlayer.getState();
    expect(st.index).toBe(0);
    expect(st.loading).toBe(false);
    expect(st.skipFrom).toBeNull();
    expect(audio.src).toContain('s1'); // still the first track
  });

  it('jumping to a specific song in the queue is not counted as a skip', async () => {
    usePlayer.getState().playQueue([song(1), song(2), song(3)], 0);
    await tick();
    getMock.mockClear();
    usePlayer.getState().jump(2);
    await tick();
    expect(getMock).toHaveBeenCalledWith('/songs/s3/stream-url', undefined);
  });

  it('applies volume and speed to the element', async () => {
    usePlayer.getState().setVolume(0.3);
    usePlayer.getState().setSpeed(1.5);
    await tick();
    expect(audio.volume).toBeCloseTo(0.3);
    expect(audio.playbackRate).toBe(1.5);
  });
});
