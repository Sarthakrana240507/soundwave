import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { session } from '@/auth/session';
import { useAuth } from '@/auth/store';
import { cn } from '@/lib/cn';
import { useTheme } from '@/lib/theme';
import { Icon, type IconName } from './icons';
import { Avatar, Button, IconButton, Toaster } from './ui';
import { useAnalytics } from '@/api/hooks';

interface Item { to: string; label: string; icon: IconName; end?: boolean; badge?: 'reports' | 'pending' }
const ADMIN: Item[] = [
  { to: '/', label: 'Dashboard', icon: 'home', end: true },
  { to: '/songs', label: 'Songs', icon: 'music', badge: 'pending' },
  { to: '/upload', label: 'Upload', icon: 'plus' },
  { to: '/artists', label: 'Artists', icon: 'user' },
  { to: '/albums', label: 'Albums', icon: 'library' },
  { to: '/genres', label: 'Genres', icon: 'radio' },
  { to: '/users', label: 'Users', icon: 'users' },
  { to: '/reports', label: 'Reports', icon: 'bell', badge: 'reports' },
  { to: '/subscriptions', label: 'Subscriptions', icon: 'crown' },
  { to: '/audit', label: 'Audit log', icon: 'lyrics' },
];
const ARTIST: Item[] = [
  { to: '/', label: 'Overview', icon: 'home', end: true },
  { to: '/my/songs', label: 'My songs', icon: 'music' },
  { to: '/my/upload', label: 'Upload', icon: 'plus' },
  { to: '/my/albums', label: 'My albums', icon: 'library' },
  { to: '/my/profile', label: 'Profile', icon: 'user' },
];

function Badges({ item }: { item: Item }) {
  const a = useAnalytics(30).data;
  const n = item.badge === 'reports' ? a?.moderation.openReports : item.badge === 'pending' ? a?.moderation.pendingSongs : 0;
  return n ? <span className="brand-gradient ml-auto rounded-full px-2 py-0.5 text-[11px] font-bold text-onbrand" aria-label={`${n} waiting`}>{n}</span> : null;
}

export function Studio() {
  const user = useAuth((s) => s.user)!;
  const { theme, toggle } = useTheme();
  const nav = useNavigate();
  const qc = useQueryClient();
  const isAdmin = user.role === 'admin';
  const items = isAdmin ? ADMIN : ARTIST;
  const out = async () => { await session.logout(); qc.clear(); nav('/login', { replace: true }); };
  return (
    <div className="flex h-full">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-[80] focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2">Skip to content</a>
      <aside className="hidden w-60 shrink-0 flex-col gap-1 border-r border-line bg-surface/60 p-4 md:flex" aria-label="Primary">
        <div className="mb-4 flex items-center gap-2 px-2 text-lg font-black"><span className="brand-gradient grid size-8 place-items-center rounded-xl text-onbrand"><Icon name="music" size={18} /></span><span>Studio<span className="block text-[10px] font-semibold uppercase tracking-widest text-muted">{isAdmin ? 'Admin' : 'Artist'}</span></span></div>
        <nav className="flex flex-col gap-1">{items.map((i) => <NavLink key={i.to} to={i.to} end={i.end} className={({ isActive }) => cn('flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold', isActive ? 'bg-surface2 text-ink' : 'text-muted hover:bg-surface2/60 hover:text-ink')}><Icon name={i.icon} size={18} />{i.label}{isAdmin && i.badge && <Badges item={i} />}</NavLink>)}</nav>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-2 border-b border-line px-4 py-3 md:px-8">
          <nav aria-label="Mobile" className="flex gap-1 overflow-x-auto md:hidden">{items.slice(0, 5).map((i) => <NavLink key={i.to} to={i.to} end={i.end} className={({ isActive }) => cn('whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold', isActive ? 'brand-gradient text-onbrand' : 'bg-surface')}>{i.label}</NavLink>)}</nav>
          <div className="ml-auto flex items-center gap-2">
            <IconButton label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} onClick={toggle}><Icon name={theme === 'dark' ? 'sun' : 'moon'} /></IconButton>
            <Avatar name={user.displayName} src={user.avatarUrl} size={32} />
            <span className="hidden text-sm font-semibold sm:block">{user.displayName}</span>
            <Button variant="ghost" size="sm" onClick={() => void out()}>Sign out</Button>
          </div>
        </header>
        <main id="main" tabIndex={-1} className="scroll-y flex-1 px-4 py-6 md:px-8"><div className="mx-auto max-w-screen-xl"><Outlet /></div></main>
      </div>
      <Toaster />
    </div>
  );
}
