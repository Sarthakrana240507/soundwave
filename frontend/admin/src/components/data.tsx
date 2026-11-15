import { useEffect, useState, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { Button, EmptyState, ErrorState, Skeleton } from './ui';

export const STATUS_STYLE: Record<string, string> = {
  approved: 'bg-ok/15 text-ok', active: 'bg-ok/15 text-ok', resolved: 'bg-ok/15 text-ok',
  pending: 'bg-[color-mix(in_srgb,var(--series-4)_20%,transparent)] text-ink', open: 'bg-[color-mix(in_srgb,var(--series-4)_20%,transparent)] text-ink', past_due: 'bg-[color-mix(in_srgb,var(--series-4)_20%,transparent)] text-ink',
  removed: 'bg-danger/15 text-danger', suspended: 'bg-danger/15 text-danger', deleted: 'bg-danger/15 text-danger', canceled: 'bg-danger/15 text-danger', expired: 'bg-danger/15 text-danger',
  dismissed: 'bg-surface2 text-muted',
};
/** Status is conveyed by the word, not colour alone. */
export const StatusBadge = ({ status }: { status: string }) => <span className={cn('inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize', STATUS_STYLE[status] ?? 'bg-surface2 text-muted')}>{status.replace('_', ' ')}</span>;

export interface Column<R> { key: string; header: string; cell: (r: R) => ReactNode; className?: string; align?: 'right' }
export function DataTable<R extends { id: string }>({ columns, rows, loading, error, onRetry, empty, hasMore, loadingMore, onLoadMore, label }: {
  columns: Column<R>[]; rows: R[]; loading?: boolean; error?: unknown; onRetry?: () => void; empty?: ReactNode; hasMore?: boolean; loadingMore?: boolean; onLoadMore?: () => void; label: string;
}) {
  if (error) return <ErrorState error={error} onRetry={onRetry} />;
  if (loading) return <div className="space-y-2" aria-busy>{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>;
  if (!rows.length) return <>{empty ?? <EmptyState title="Nothing here" />}</>;
  return (
    <div className="space-y-3">
      <div className="scroll-y overflow-x-auto rounded-2xl border border-line">
        <table aria-label={label} className="w-full min-w-[640px] border-collapse text-sm">
          <thead className="bg-surface2 text-left text-xs uppercase tracking-wide text-muted"><tr>{columns.map((c) => <th key={c.key} scope="col" className={cn('px-4 py-3 font-semibold', c.align === 'right' && 'text-right')}>{c.header}</th>)}</tr></thead>
          <tbody>{rows.map((r) => <tr key={r.id} className="border-t border-line hover:bg-surface2/50">{columns.map((c) => <td key={c.key} className={cn('px-4 py-3 align-middle', c.align === 'right' && 'text-right tabular-nums', c.className)}>{c.cell(r)}</td>)}</tr>)}</tbody>
        </table>
      </div>
      {hasMore && <div className="flex justify-center"><Button variant="secondary" loading={loadingMore} onClick={onLoadMore}>Load more</Button></div>}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return <header className="mb-6 flex flex-wrap items-end justify-between gap-3"><div><h1 className="text-3xl font-black tracking-tight">{title}</h1>{subtitle && <p className="text-muted">{subtitle}</p>}</div><div className="flex flex-wrap gap-2">{actions}</div></header>;
}

export function Tabs<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; count?: number }[]; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => <button key={o.value} role="tab" aria-selected={value === o.value} onClick={() => onChange(o.value)} className={cn('rounded-full px-4 py-1.5 text-sm font-semibold', value === o.value ? 'brand-gradient text-onbrand' : 'bg-surface hover:bg-surface2')}>{o.label}{o.count ? <span className="ml-1.5 opacity-80">{o.count}</span> : null}</button>)}
    </div>
  );
}

export function useDebounced<T>(v: T, ms = 300) {
  const [d, setD] = useState(v);
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return d;
}

export function SearchBox({ value, onChange, placeholder, label }: { value: string; onChange: (v: string) => void; placeholder: string; label: string }) {
  return <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={label} className="w-full max-w-xs rounded-xl border border-line bg-surface px-3.5 py-2 text-sm" />;
}

export function Confirm({ open, title, body, confirmLabel, danger, busy, onConfirm, onClose, children }: { open: boolean; title: string; body: ReactNode; confirmLabel: string; danger?: boolean; busy?: boolean; onConfirm: () => void; onClose: () => void; children?: ReactNode }) {
  return (
    <ModalLazy open={open} onClose={onClose} title={title}>
      <div className="space-y-4"><div className="text-sm text-muted">{body}</div>{children}<div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant={danger ? 'danger' : 'primary'} loading={busy} onClick={onConfirm}>{confirmLabel}</Button></div></div>
    </ModalLazy>
  );
}
import { Modal as ModalLazy } from './ui';

export function KPI({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: string; tone?: 'warn' | 'bad' }) {
  return (
    <div className="rounded-2xl border border-line bg-surface p-4">
      <p className="text-sm text-muted">{label}</p>
      <p className={cn('mt-1 text-3xl font-black tabular-nums', tone === 'bad' && 'text-danger')}>{value}</p>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}
