import { describe, expect, it } from 'vitest';
import { editDistance, fuzzyMatch, normalize } from '../../src/utils/fuzzy.js';
import { relevance } from '../../src/services/search.service.js';

describe('fuzzy matching', () => {
  it('computes OSA distance incl. transpositions', () => {
    expect(editDistance('kitten', 'sitting', 5)).toBe(3);
    expect(editDistance('ab', 'ba')).toBe(1);
    expect(editDistance('same', 'same')).toBe(0);
    expect(editDistance('abcdef', 'uvwxyz', 2)).toBeGreaterThan(2);
  });
  it('normalises accents, case and punctuation', () => {
    expect(normalize('  Beyoncé — Halo!! ')).toBe('beyonce halo');
  });
  it('tolerates typos proportional to word length', () => {
    expect(fuzzyMatch('begining', 'The Beginning')).not.toBeNull();
    expect(fuzzyMatch('aurora synht', 'Aurora Synth')).not.toBeNull(); // transposition
    expect(fuzzyMatch('cat', 'cut')).toBeNull(); // short words must match exactly
    expect(fuzzyMatch('zebra', 'Aurora Synth')).toBeNull();
  });
  it('requires every query token to match', () => {
    expect(fuzzyMatch('aurora zzzz', 'Aurora Synth')).toBeNull();
    expect(fuzzyMatch('aur syn', 'Aurora Synth')).toBe(0); // prefixes
  });
  it('ranks exact > prefix > word-prefix > substring', () => {
    const r = (t: string) => relevance('sun', t);
    expect(r('Sun')).toBeGreaterThan(r('Sunrise'));
    expect(r('Sunrise')).toBeGreaterThan(r('Morning Sun'));
    expect(r('Morning Sun')).toBeGreaterThan(r('Moonsun'));
    expect(r('Moonsun')).toBeGreaterThan(r('Rain'));
  });
});
