import { describe, expect, it } from 'vitest';
import { fmtCount, fmtDuration, fmtTime, gradientFor, initials, timeAgo } from '@/lib/format';

describe('format', () => {
  it('formats time defensively', () => {
    expect(fmtTime(65)).toBe('1:05');
    expect(fmtTime(0)).toBe('0:00');
    expect(fmtTime(NaN)).toBe('0:00');
    expect(fmtTime(-3)).toBe('0:00');
    expect(fmtTime(3599)).toBe('59:59');
  });
  it('formats durations and counts', () => {
    expect(fmtDuration(45 * 60)).toBe('45 min');
    expect(fmtDuration(95 * 60)).toBe('1 hr 35 min');
    expect(fmtCount(1500)).toBe('1.5K');
  });
  it('relative time', () => {
    expect(timeAgo(new Date(Date.now() - 5000).toISOString())).toBe('just now');
    expect(timeAgo(new Date(Date.now() - 3 * 3600_000).toISOString())).toBe('3h ago');
    expect(timeAgo(new Date(Date.now() - 2 * 86400_000).toISOString())).toBe('2d ago');
  });
  it('initials and stable gradients', () => {
    expect(initials('Ada Lovelace King')).toBe('AL');
    expect(gradientFor('x')).toBe(gradientFor('x'));
    expect(gradientFor('x')).not.toBe(gradientFor('y'));
  });
});
