import { describe, expect, it } from 'vitest';
import { buildProfile, diversify, explain, isColdStart, scoreCandidates, seededShuffle, type Candidate } from '../../src/services/recommendation.service.js';

const NOW = new Date('2026-06-15T10:00:00Z'); // morning (UTC)
const ago = (days: number, hour = 10) => new Date(NOW.getTime() - days * 86_400_000 + (hour - 10) * 3_600_000);
const ev = (o: Partial<{ songId: string; artistId: string; genreIds: string[]; listenedSec: number; completed: boolean; skipped: boolean; playedAt: Date }>) => ({
  songId: 's', artistId: 'A', genreIds: ['rock'], listenedSec: 200, completed: true, skipped: false, playedAt: ago(1), ...o,
});
const profile = (events: ReturnType<typeof ev>[], extra: Partial<Parameters<typeof buildProfile>[0]> = {}) =>
  buildProfile({ events, likedSongs: [], followedArtists: [], negative: [], now: NOW, tzOffsetMin: 0, ...extra });
const cand = (id: string, o: Partial<Candidate> = {}): Candidate => ({
  id, artistId: 'X', genreIds: [], playCount: 10, skipCount: 0, releasedAt: ago(365), sources: new Set(), cf: 0, doc: {}, ...o,
});

describe('profile building', () => {
  it('weights recent listens above old ones (30-day half-life)', () => {
    const p = profile([ev({ songId: '1', genreIds: ['rock'], playedAt: ago(1) }), ev({ songId: '2', genreIds: ['jazz'], playedAt: ago(60) })]);
    expect(p.genre.get('rock')!).toBeGreaterThan(p.genre.get('jazz')! * 3);
  });
  it('treats skips as negative signal and completes as positive', () => {
    const p = profile([ev({ artistId: 'good' }), ev({ artistId: 'bad', completed: false, skipped: true, listenedSec: 3 })]);
    expect(p.artist.get('good')!).toBeGreaterThan(0);
    expect(p.artist.get('bad')!).toBeLessThan(0);
  });
  it('splits a song\'s weight across its genres and adds likes/follows', () => {
    const p = profile([ev({ genreIds: ['a', 'b'] })], { likedSongs: [{ id: 'L', artistId: 'LA', genreIds: ['c'] }], followedArtists: [{ id: 'FA', genreIds: ['d'] }] });
    expect(p.genre.get('a')).toBeCloseTo(p.genre.get('b')!);
    expect(p.artist.get('LA')).toBe(1.5);
    expect(p.artist.get('FA')).toBe(2.5);
    expect(p.likedSongIds.has('L')).toBe(true);
  });
  it('builds time-of-day affinity only from the current bucket', () => {
    const p = profile([ev({ genreIds: ['morning-g'], playedAt: ago(1, 9) }), ev({ genreIds: ['night-g'], playedAt: ago(1, 23) })]);
    expect(p.timeGenre.has('morning-g')).toBe(true);
    expect(p.timeGenre.has('night-g')).toBe(false);
  });
  it('flags cold start until enough signal exists', () => {
    expect(isColdStart(profile([]))).toBe(true);
    expect(isColdStart(profile([ev({}), ev({}), ev({}), ev({})]))).toBe(false);
  });
  it('excludes disliked songs and penalises artists disliked twice', () => {
    const p = profile([], { negative: [{ songId: '1', artistId: 'Z' }, { songId: '2', artistId: 'Z' }] });
    expect([...p.excluded]).toEqual(['1', '2']);
    expect(p.penalisedArtists.has('Z')).toBe(true);
  });
});

describe('scoring', () => {
  const p = profile([ev({ artistId: 'A', genreIds: ['rock'] }), ev({ artistId: 'A', genreIds: ['rock'] }), ev({ artistId: 'A', genreIds: ['rock'] }), ev({ artistId: 'A', genreIds: ['rock'] })]);

  it('ranks songs matching taste above unrelated ones', () => {
    const s = scoreCandidates([cand('other', { genreIds: ['pop'], artistId: 'B' }), cand('match', { genreIds: ['rock'], artistId: 'A' })], p, NOW, false);
    expect(s[0]!.c.id).toBe('match');
  });
  it('drops excluded songs', () => {
    const pe = profile([], { negative: [{ songId: 'bad' }] });
    expect(scoreCandidates([cand('bad')], pe, NOW, false)).toHaveLength(0);
  });
  it('penalises recently played songs and high skip rates', () => {
    const played = buildProfile({ events: [ev({ songId: 'r', playedAt: new Date(NOW.getTime() - 3_600_000) }), ev({}), ev({}), ev({})], likedSongs: [], followedArtists: [], negative: [], now: NOW, tzOffsetMin: 0 });
    const fresh = scoreCandidates([cand('r', { genreIds: ['rock'], artistId: 'A' }), cand('n', { genreIds: ['rock'], artistId: 'A' })], played, NOW, false);
    expect(fresh[0]!.c.id).toBe('n');
    const skippy = scoreCandidates([cand('skip', { genreIds: ['rock'], artistId: 'A', playCount: 5, skipCount: 100 }), cand('ok', { genreIds: ['rock'], artistId: 'A', playCount: 5, skipCount: 0 })], p, NOW, false);
    expect(skippy[0]!.c.id).toBe('ok');
  });
  it('uses collaborative score only when CF data exists', () => {
    const a = cand('cf', { genreIds: ['pop'], artistId: 'B', cf: 1 });
    const b = cand('plain', { genreIds: ['pop'], artistId: 'B', cf: 0 });
    expect(scoreCandidates([b, a], p, NOW, true)[0]!.c.id).toBe('cf');
    const noCf = scoreCandidates([a, b], p, NOW, false);
    expect(noCf[0]!.score).toBeCloseTo(noCf[1]!.score);
  });
  it('cold start falls back to popularity and freshness', () => {
    const cold = profile([]);
    const s = scoreCandidates([cand('quiet', { playCount: 1 }), cand('hit', { playCount: 5000 })], cold, NOW, false);
    expect(s[0]!.c.id).toBe('hit');
  });
  it('diversify caps songs per artist and interleaves', () => {
    const many = ['a1', 'a2', 'a3', 'a4', 'a5'].map((id) => cand(id, { artistId: 'A', genreIds: ['rock'] }));
    const other = cand('b1', { artistId: 'B', genreIds: ['rock'] });
    const scored = scoreCandidates([...many, other], p, NOW, false);
    const out = diversify(scored, 6);
    expect(out.filter((x) => x.c.artistId === 'A').length).toBeLessThanOrEqual(3);
    expect(out.some((x) => x.c.id === 'b1')).toBe(true);
  });
  it('explains recommendations with human reasons', () => {
    const [top] = scoreCandidates([cand('m', { genreIds: ['rock'], artistId: 'A' })], p, NOW, false);
    const reasons = explain(top!, { genre: new Map([['rock', 'Rock']]), artist: new Map([['A', 'The Band']]) }, p, false);
    expect(reasons.join(' ')).toMatch(/The Band|Rock/);
    expect(explain(top!, { genre: new Map(), artist: new Map() }, profile([]), true).length).toBeGreaterThan(0);
  });
  it('seededShuffle is deterministic per seed and a permutation', () => {
    const arr = [1, 2, 3, 4, 5, 6, 7, 8];
    expect(seededShuffle(arr, 'u:2026-06-15')).toEqual(seededShuffle(arr, 'u:2026-06-15'));
    expect(seededShuffle(arr, 'u:2026-06-15')).not.toEqual(seededShuffle(arr, 'u:2026-06-16'));
    expect([...seededShuffle(arr, 'x')].sort()).toEqual(arr);
  });
});
