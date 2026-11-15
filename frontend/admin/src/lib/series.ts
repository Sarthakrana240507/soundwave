/**
 * The API returns only days that had activity. Charts need the whole window, otherwise a quiet platform draws isolated
 * dots (no line) and a gap looks like a continuous trend. Days are UTC calendar days, matching the server's grouping.
 */
export function fillDays<T extends { date: string }>(rows: T[], days: number, zero: (date: string) => T, now: Date = new Date()): T[] {
  const byDate = new Map(rows.map((r) => [r.date, r]));
  const out: T[] = [];
  const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  for (let i = days - 1; i >= 0; i--) {
    const date = new Date(end - i * 86_400_000).toISOString().slice(0, 10);
    out.push(byDate.get(date) ?? zero(date));
  }
  return out;
}
