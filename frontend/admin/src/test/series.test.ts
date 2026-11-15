import { describe, expect, it } from 'vitest';
import { fillDays } from '@/lib/series';

const now = new Date('2026-11-15T18:30:00Z');
describe('fillDays', () => {
  const zero = (date: string) => ({ date, plays: 0 });
  it('covers the whole window ending today, oldest first', () => {
    const out = fillDays([], 7, zero, now);
    expect(out).toHaveLength(7);
    expect(out[0]!.date).toBe('2026-11-09');
    expect(out.at(-1)!.date).toBe('2026-11-15');
  });
  it('keeps real values and zero-fills the gaps', () => {
    const out = fillDays([{ date: '2026-11-13', plays: 5 }, { date: '2026-11-15', plays: 2 }], 4, zero, now);
    expect(out.map((r) => r.plays)).toEqual([0, 5, 0, 2]);
  });
  it('ignores rows outside the window and handles month boundaries', () => {
    const out = fillDays([{ date: '2026-01-01', plays: 99 }], 3, zero, new Date('2026-12-01T00:00:00Z'));
    expect(out.map((r) => r.date)).toEqual(['2026-11-29', '2026-11-30', '2026-12-01']);
    expect(out.every((r) => r.plays === 0)).toBe(true);
  });
  it('uses UTC days so late-evening local times do not shift the window', () => {
    expect(fillDays([], 1, zero, new Date('2026-11-15T23:59:59Z'))[0]!.date).toBe('2026-11-15');
  });
});
