/** Optimal-string-alignment (Damerau-Levenshtein) distance with an early-exit bound. */
export function editDistance(a: string, b: string, max = 3): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const prev2: number[] = [];
  let prev: number[] = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur: number[] = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let d = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, prev2[j - 2]! + 1);
      cur[j] = d;
      rowMin = Math.min(rowMin, d);
    }
    if (rowMin > max) return max + 1;
    prev2.splice(0, prev2.length, ...prev);
    prev = cur;
  }
  return prev[b.length]!;
}

export const normalize = (s: string) =>
  s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();

/** Allowed typos grow with word length: 0 for <=3 chars, 1 for 4-7, 2 for 8+. */
const allowed = (len: number) => (len <= 3 ? 0 : len <= 7 ? 1 : 2);

/** Every query token must be within tolerance of some token in the text (or be a prefix of it). Returns total distance or null. */
export function fuzzyMatch(query: string, text: string): number | null {
  const qs = normalize(query).split(' ').filter(Boolean);
  const ts = normalize(text).split(' ').filter(Boolean);
  if (!qs.length || !ts.length) return null;
  let total = 0;
  for (const q of qs) {
    let best = Infinity;
    for (const t of ts) {
      if (t.startsWith(q)) { best = 0; break; }
      const tol = allowed(q.length);
      if (tol === 0) continue;
      const d = Math.min(editDistance(q, t, tol), editDistance(q, t.slice(0, q.length), tol));
      if (d <= tol) best = Math.min(best, d);
    }
    if (best === Infinity) return null;
    total += best;
  }
  return total;
}
