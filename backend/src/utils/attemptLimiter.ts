/**
 * Counts *failed* attempts per key (e.g. user id) in a sliding window and refuses further tries once the limit is hit.
 * Used to make guessing capability-style secrets (room codes) impractical. In-memory, so it is per API instance: with N replicas
 * an attacker gets at most N× the budget. Memory is bounded: expired keys are dropped and the table is capped.
 */
export class AttemptLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
    private readonly maxKeys = 10_000,
  ) {}

  private recent(key: string): number[] {
    const cutoff = this.now() - this.windowMs;
    const list = (this.hits.get(key) ?? []).filter((t) => t > cutoff);
    if (list.length) this.hits.set(key, list);
    else this.hits.delete(key);
    return list;
  }

  /** True while the key may still try. */
  allowed(key: string): boolean {
    return this.recent(key).length < this.max;
  }

  /** Call after a failed attempt. */
  fail(key: string): void {
    const list = this.recent(key);
    list.push(this.now());
    if (!this.hits.has(key) && this.hits.size >= this.maxKeys) {
      const oldest = this.hits.keys().next().value; // Map keeps insertion order: evict the longest-idle key
      if (oldest !== undefined) this.hits.delete(oldest);
    }
    this.hits.set(key, list);
  }

  /** Seconds until the key may try again (0 if it may now). */
  retryAfterSec(key: string): number {
    const list = this.recent(key);
    if (list.length < this.max) return 0;
    return Math.max(1, Math.ceil(((list[0] as number) + this.windowMs - this.now()) / 1000));
  }

  reset(): void {
    this.hits.clear();
  }
}
