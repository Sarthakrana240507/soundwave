import { useState, type ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, LabelList, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { cn } from '@/lib/cn';
import { fmtCount } from '@/lib/format';

/** Marks carry series colour; every piece of text uses text tokens. */
const AXIS = { fill: 'var(--muted)', fontSize: 12 } as const;
const GRID = 'var(--chart-grid)';
export const SERIES = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)', 'var(--series-4)'] as const;
const short = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const full = new Intl.NumberFormat('en');

export function ChartCard({ title, subtitle, table, children, legend }: { title: string; subtitle?: string; table: { head: string[]; rows: (string | number)[][] }; children: ReactNode; legend?: { name: string; color: string }[] }) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section aria-label={title} className="rounded-2xl border border-line bg-surface p-4">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div><h2 className="font-bold">{title}</h2>{subtitle && <p className="text-xs text-muted">{subtitle}</p>}</div>
        <button onClick={() => setAsTable((v) => !v)} aria-pressed={asTable} className="rounded-lg border border-line px-2.5 py-1 text-xs font-semibold text-muted hover:text-ink">{asTable ? 'Show chart' : 'Show table'}</button>
      </div>
      {legend && legend.length > 1 && (
        <ul className="mb-2 flex flex-wrap gap-4 text-xs text-muted" aria-label="Legend">
          {legend.map((l) => <li key={l.name} className="flex items-center gap-1.5"><span aria-hidden className="inline-block h-0.5 w-4 rounded" style={{ background: l.color, height: 3 }} /><span>{l.name}</span></li>)}
        </ul>
      )}
      {asTable ? (
        <div className="scroll-y max-h-72 overflow-auto"><table className="w-full text-sm"><thead className="text-left text-xs text-muted"><tr>{table.head.map((h) => <th key={h} scope="col" className="py-1.5 pr-4 font-semibold">{h}</th>)}</tr></thead><tbody>{table.rows.map((r, i) => <tr key={i} className="border-t border-line">{r.map((c, j) => <td key={j} className={cn('py-1.5 pr-4', j > 0 && 'tabular-nums')}>{typeof c === 'number' ? full.format(c) : c}</td>)}</tr>)}</tbody></table></div>
      ) : children}
    </section>
  );
}

function TooltipBox({ title, rows }: { title: string; rows: { name: string; color: string; value: number }[] }) {
  return (
    <div className="rounded-xl border border-line bg-surface px-3 py-2 text-xs shadow-xl" role="status">
      <p className="mb-1 font-semibold text-ink">{title}</p>
      {rows.map((r) => <p key={r.name} className="flex items-center gap-2 text-muted"><span aria-hidden className="size-2 rounded-full" style={{ background: r.color }} />{r.name}<b className="ml-auto pl-4 tabular-nums text-ink">{full.format(r.value)}</b></p>)}
    </div>
  );
}

/** Line: 2px, no dots until hover (8px dot with a 2px surface ring), hairline solid grid, crosshair + tooltip. */
export function TimeLines({ data, series, height = 260 }: { data: Record<string, string | number>[]; series: { key: string; name: string; color: string }[]; height?: number }) {
  return (
    <div style={{ height }} role="img" aria-label={`${series.map((s) => s.name).join(' and ')} over time. Use the table view for exact values.`}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid stroke={GRID} vertical={false} strokeDasharray="0" />
          <XAxis dataKey="date" tickFormatter={short} tick={AXIS} tickLine={false} axisLine={false} minTickGap={24} />
          <YAxis tick={AXIS} tickLine={false} axisLine={false} width={44} tickFormatter={(v: number) => (v >= 10_000 ? fmtCount(v) : full.format(v))} allowDecimals={false} />
          <Tooltip cursor={{ stroke: 'var(--muted)', strokeWidth: 1 }} content={({ active, payload, label }) => active && payload?.length ? <TooltipBox title={short(String(label))} rows={payload.map((p) => ({ name: String(p.name), color: String(p.color), value: Number(p.value) }))} /> : null} />
          {series.map((s) => <Line key={s.key} type="linear" dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" dot={false} activeDot={{ r: 4, fill: s.color, stroke: 'var(--surface)', strokeWidth: 2 }} isAnimationActive={false} />)}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Columns: <=24px, 4px rounded data end, square at the baseline. One series, so no legend box. */
export function Columns({ data, dataKey, name, color = SERIES[0], height = 220 }: { data: Record<string, string | number>[]; dataKey: string; name: string; color?: string; height?: number }) {
  return (
    <div style={{ height }} role="img" aria-label={`${name} per day. Use the table view for exact values.`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid stroke={GRID} vertical={false} strokeDasharray="0" />
          <XAxis dataKey="date" tickFormatter={short} tick={AXIS} tickLine={false} axisLine={false} minTickGap={24} />
          <YAxis tick={AXIS} tickLine={false} axisLine={false} width={36} allowDecimals={false} />
          <Tooltip cursor={{ fill: 'var(--surface-2)', opacity: 0.5 }} content={({ active, payload, label }) => active && payload?.length ? <TooltipBox title={short(String(label))} rows={[{ name, color, value: Number(payload[0]!.value) }]} /> : null} />
          <Bar dataKey={dataKey} name={name} fill={color} maxBarSize={20} radius={[4, 4, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Ranked horizontal bars with the value at the tip (labels beyond the bar end so text is never clipped by its mark). */
export function RankedBars({ data, labelKey, valueKey, name, color = SERIES[0] }: { data: Record<string, string | number>[]; labelKey: string; valueKey: string; name: string; color?: string }) {
  const height = Math.max(120, data.length * 34 + 16);
  return (
    <div style={{ height }} role="img" aria-label={`${name}, ranked. Use the table view for exact values.`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 48, bottom: 0, left: 0 }}>
          <XAxis type="number" hide />
          <YAxis type="category" dataKey={labelKey} width={130} tick={AXIS} tickLine={false} axisLine={false} tickFormatter={(v: string) => (v.length > 18 ? `${v.slice(0, 17)}…` : v)} />
          <Tooltip cursor={{ fill: 'var(--surface-2)', opacity: 0.5 }} content={({ active, payload }) => active && payload?.length ? <TooltipBox title={String(payload[0]!.payload[labelKey])} rows={[{ name, color, value: Number(payload[0]!.value) }]} /> : null} />
          <Bar dataKey={valueKey} name={name} fill={color} barSize={16} radius={[0, 4, 4, 0]} isAnimationActive={false}>
            <LabelList dataKey={valueKey} position="right" fill="var(--text)" fontSize={12} formatter={(v: unknown) => full.format(Number(v))} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** One whole split into parts: 2px surface gaps, widths proportional, legend lists names + counts (the relief for low-contrast hues). */
export function SegmentedBar({ parts }: { parts: { name: string; value: number }[] }) {
  const total = parts.reduce((n, p) => n + p.value, 0);
  const nonzero = parts.filter((p) => p.value > 0);
  if (!total) return <p className="py-6 text-center text-sm text-muted">No data yet.</p>;
  return (
    <div className="space-y-3">
      <div role="img" aria-label={parts.map((p) => `${p.name}: ${p.value} (${Math.round((p.value / total) * 100)}%)`).join(', ')} className="flex h-7 w-full overflow-hidden rounded-lg" style={{ gap: 2 }}>
        {nonzero.map((p) => { const i = parts.indexOf(p); const pct = (p.value / total) * 100; return <div key={p.name} title={`${p.name}: ${full.format(p.value)} (${Math.round(pct)}%)`} className="grid place-items-center overflow-visible rounded text-[11px] font-bold" style={{ width: `${pct}%`, background: SERIES[i % 4], color: '#000' /* only black clears 4.5:1 on every series colour, light and dark */ }}>{pct >= 12 ? `${Math.round(pct)}%` : ''}</div>; })}
      </div>
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm" aria-label="Breakdown">
        {parts.map((p, i) => <li key={p.name} className="flex items-center gap-2"><span aria-hidden className="size-2.5 rounded-sm" style={{ background: SERIES[i % 4] }} /><span className="capitalize text-muted">{p.name}</span><b className="tabular-nums">{full.format(p.value)}</b></li>)}
      </ul>
    </div>
  );
}
