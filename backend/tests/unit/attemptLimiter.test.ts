import { describe, expect, it } from 'vitest';
import { AttemptLimiter } from '../../src/utils/attemptLimiter.js';

describe('AttemptLimiter', () => {
  it('blocks after max failures inside the window and reports when to retry', () => {
    let t = 0;
    const l = new AttemptLimiter(3, 60_000, () => t);
    for (let i = 0; i < 3; i++) { expect(l.allowed('u')).toBe(true); l.fail('u'); t += 1000; }
    expect(l.allowed('u')).toBe(false);
    expect(l.allowed('other')).toBe(true);
    expect(l.retryAfterSec('u')).toBe(57); // oldest failure at t=0 expires at 60s; now is 3s
  });

  it('forgets failures once they leave the window', () => {
    let t = 0;
    const l = new AttemptLimiter(2, 10_000, () => t);
    l.fail('u'); l.fail('u');
    expect(l.allowed('u')).toBe(false);
    t = 10_001;
    expect(l.allowed('u')).toBe(true);
    expect(l.retryAfterSec('u')).toBe(0);
  });

  it('keeps memory bounded by evicting the longest-idle key', () => {
    const l = new AttemptLimiter(1, 60_000, () => 0, 3);
    for (const k of ['a', 'b', 'c', 'd']) l.fail(k);
    expect(l.allowed('a')).toBe(true); // evicted
    expect(l.allowed('d')).toBe(false);
  });
});
