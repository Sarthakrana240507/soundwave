import { Link } from 'react-router-dom';
import { cn } from '@/lib/cn';
import { Cover, Skeleton } from './ui';
import { Icon } from './icons';

export function MediaCard({ to, id, title, subtitle, src, round, onPlay, badge }: { to: string; id: string; title: string; subtitle?: string | null; src?: string | null; round?: boolean; onPlay?: () => void; badge?: string }) {
  return (
    <div className="group relative w-40 shrink-0 rounded-2xl bg-surface p-3 transition hover:bg-surface2 sm:w-44">
      <Link to={to} className="block" aria-label={`${title}${subtitle ? ` — ${subtitle}` : ''}`}>
        <div className="relative"><Cover id={id} src={src} title={title} round={round} className="shadow-lg" />{badge && <span className="absolute left-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-bold text-white">{badge}</span>}</div>
        <p className={cn('mt-3 truncate font-semibold', round && 'text-center')}>{title}</p>
        {subtitle && <p className={cn('truncate text-sm text-muted', round && 'text-center')}>{subtitle}</p>}
      </Link>
      {onPlay && (
        <button onClick={onPlay} aria-label={`Play ${title}`} className="brand-gradient absolute right-5 top-[7.4rem] grid size-11 translate-y-2 place-items-center rounded-full text-onbrand opacity-0 shadow-xl transition group-hover:translate-y-0 group-hover:opacity-100 focus-visible:translate-y-0 focus-visible:opacity-100">
          <Icon name="play" />
        </button>
      )}
    </div>
  );
}

export function Shelf({ children }: { children: React.ReactNode }) {
  return <div className="scroll-y -mx-4 flex gap-3 overflow-x-auto overflow-y-hidden px-4 pb-2 md:-mx-8 md:px-8">{children}</div>;
}
export const ShelfSkeleton = ({ n = 6 }: { n?: number }) => (
  <Shelf>{Array.from({ length: n }, (_, i) => <div key={i} className="w-40 shrink-0 space-y-3 p-3 sm:w-44"><Skeleton className="aspect-square w-full" /><Skeleton className="h-4 w-3/4" /><Skeleton className="h-3 w-1/2" /></div>)}</Shelf>
);
export const ListSkeleton = ({ n = 6 }: { n?: number }) => (
  <div className="space-y-2">{Array.from({ length: n }, (_, i) => <div key={i} className="flex items-center gap-3 px-2"><Skeleton className="size-10" /><div className="flex-1 space-y-2"><Skeleton className="h-4 w-1/2" /><Skeleton className="h-3 w-1/3" /></div></div>)}</div>
);
