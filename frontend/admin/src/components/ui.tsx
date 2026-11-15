import { useEffect, useId, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import { create } from 'zustand';
import { cn } from '@/lib/cn';
import { gradientFor, initials } from '@/lib/format';

/* ---------- Button ---------- */
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; size?: 'sm' | 'md'; loading?: boolean };
export function Button({ variant = 'primary', size = 'md', loading, className, children, disabled, ...p }: BtnProps) {
  return (
    <button
      {...p}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-full font-semibold transition disabled:cursor-not-allowed disabled:opacity-50',
        size === 'sm' ? 'px-3.5 py-1.5 text-sm' : 'px-5 py-2.5 text-sm',
        variant === 'primary' && 'brand-gradient text-onbrand hover:brightness-110',
        variant === 'secondary' && 'border border-line bg-surface2 text-ink hover:bg-surface',
        variant === 'ghost' && 'text-muted hover:bg-surface2 hover:text-ink',
        variant === 'danger' && 'bg-danger text-onbrand hover:brightness-110',
        className,
      )}
    >
      {loading && <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />}
      {children}
    </button>
  );
}

export function IconButton({ label, className, children, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button {...p} aria-label={label} title={label} className={cn('inline-flex size-9 items-center justify-center rounded-full text-muted transition hover:bg-surface2 hover:text-ink disabled:opacity-40', className)}>
      {children}
    </button>
  );
}

/* ---------- Field ---------- */
export function Field({ label, error, hint, className, ...p }: InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string; hint?: string }) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-sm font-medium text-ink">{label}</label>
      <input
        id={id}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-e` : hint ? `${id}-h` : undefined}
        {...p}
        className={cn('w-full rounded-xl border bg-surface2 px-3.5 py-2.5 text-ink placeholder:text-muted/70', error ? 'border-danger' : 'border-line focus:border-brand', className)}
      />
      {error ? <p id={`${id}-e`} role="alert" className="text-sm text-danger">{error}</p> : hint ? <p id={`${id}-h`} className="text-sm text-muted">{hint}</p> : null}
    </div>
  );
}

/* ---------- States ---------- */
export const Skeleton = ({ className }: { className?: string }) => <div aria-hidden className={cn('skeleton', className)} />;

export function EmptyState({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-line px-6 py-14 text-center">
      <div className="brand-gradient size-12 rounded-2xl opacity-80" aria-hidden />
      <h3 className="text-lg font-semibold">{title}</h3>
      {body && <p className="max-w-sm text-sm text-muted">{body}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const msg = error instanceof Error ? error.message : 'Something went wrong';
  return (
    <div role="alert" className="flex flex-col items-center gap-3 rounded-2xl border border-danger/40 bg-danger/5 px-6 py-10 text-center">
      <h3 className="text-lg font-semibold">We couldn't load this</h3>
      <p className="max-w-sm text-sm text-muted">{msg}</p>
      {onRetry && <Button variant="secondary" onClick={onRetry}>Try again</Button>}
    </div>
  );
}

/** One component for the full loading/error/empty/success lifecycle so every screen handles all four. */
export function QueryBoundary<T>({ q, skeleton, empty, isEmpty, children }: {
  q: { data: T | undefined; isLoading: boolean; isError: boolean; error: unknown; refetch: () => unknown };
  skeleton: ReactNode; empty?: ReactNode; isEmpty?: (d: T) => boolean; children: (d: T) => ReactNode;
}) {
  if (q.isLoading) return <>{skeleton}</>;
  if (q.isError || q.data === undefined) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (empty && isEmpty?.(q.data)) return <>{empty}</>;
  return <>{children(q.data)}</>;
}

/* ---------- Avatar / Cover ---------- */
export function Avatar({ name, src, size = 40 }: { name: string; src?: string | null; size?: number }) {
  return src ? (
    <img src={src} alt="" width={size} height={size} loading="lazy" className="rounded-full object-cover" style={{ width: size, height: size }} />
  ) : (
    <div aria-hidden className="grid place-items-center rounded-full text-xs font-bold text-white" style={{ width: size, height: size, background: gradientFor(name) }}>{initials(name)}</div>
  );
}

export function Cover({ id, src, title, className, round }: { id: string; src?: string | null; title: string; className?: string; round?: boolean }) {
  return src ? (
    <img src={src} alt="" loading="lazy" decoding="async" className={cn('aspect-square w-full object-cover', round ? 'rounded-full' : 'rounded-xl', className)} />
  ) : (
    <div aria-hidden className={cn('grid aspect-square w-full place-items-center text-2xl font-black text-white/90', round ? 'rounded-full' : 'rounded-xl', className)} style={{ background: gradientFor(id) }}>
      {initials(title)}
    </div>
  );
}

/* ---------- Toasts ---------- */
interface Toast { id: number; kind: 'ok' | 'error' | 'info'; text: string }
export const useToasts = create<{ items: Toast[]; push: (kind: Toast['kind'], text: string) => void; dismiss: (id: number) => void }>((set) => ({
  items: [],
  push: (kind, text) => {
    const id = Date.now() + Math.random();
    set((s) => ({ items: [...s.items.slice(-3), { id, kind, text }] }));
    setTimeout(() => set((s) => ({ items: s.items.filter((t) => t.id !== id) })), 4500);
  },
  dismiss: (id) => set((s) => ({ items: s.items.filter((t) => t.id !== id) })),
}));
export const toast = { ok: (t: string) => useToasts.getState().push('ok', t), error: (t: string) => useToasts.getState().push('error', t), info: (t: string) => useToasts.getState().push('info', t) };

export function Toaster() {
  const { items, dismiss } = useToasts();
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-28 z-[70] flex flex-col items-center gap-2 px-4 md:bottom-24" aria-live="polite">
      {items.map((t) => (
        <button key={t.id} onClick={() => dismiss(t.id)} role={t.kind === 'error' ? 'alert' : 'status'}
          className={cn('glass pointer-events-auto max-w-md rounded-xl border px-4 py-2.5 text-left text-sm shadow-xl', t.kind === 'error' ? 'border-danger/60' : t.kind === 'ok' ? 'border-ok/60' : 'border-line')}>
          {t.text}
        </button>
      ))}
    </div>
  );
}

/* ---------- Modal ---------- */
export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); prev?.focus(); };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-black/60 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className="glass w-full max-w-md rounded-2xl border border-line p-5 shadow-2xl">
        <div className="mb-3 flex items-center justify-between"><h2 className="text-lg font-bold">{title}</h2><IconButton label="Close" onClick={onClose}>✕</IconButton></div>
        {children}
      </div>
    </div>
  );
}

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex items-end justify-between"><h2 className="text-xl font-bold tracking-tight">{title}</h2>{action}</div>
      {children}
    </section>
  );
}
