import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useUnread } from '@/api/hooks';
import { session } from '@/auth/session';
import { useAuth } from '@/auth/store';
import { cn } from '@/lib/cn';
import { useTheme } from '@/lib/theme';
import { useLiveNotifications } from '@/lib/socket';
import { FullPlayer, PlayerBar, QueuePanel } from '@/player/PlayerUI';
import { resetPlayback } from '@/player/engine';
import { usePlayer } from '@/player/store';
import { Icon, type IconName } from './icons';
import { Avatar, IconButton, Toaster } from './ui';
import { initials } from '@/lib/format';

const NAV: { to: string; label: string; icon: IconName }[] = [
  { to: '/', label: 'Home', icon: 'home' },
  { to: '/search', label: 'Search', icon: 'search' },
  { to: '/library', label: 'Your Library', icon: 'library' },
  { to: '/premium', label: 'Premium', icon: 'crown' },
];
const MORE: { to: string; label: string; icon: IconName }[] = [
  { to: '/rooms', label: 'Listening Rooms', icon: 'radio' },
  { to: '/friends', label: 'Friend Activity', icon: 'users' },
];

const link = ({ isActive }: { isActive: boolean }) => cn('flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition', isActive ? 'bg-surface2 text-ink' : 'text-muted hover:bg-surface2/60 hover:text-ink');

function UserMenu() {
  const user = useAuth((s) => s.user)!;
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const nav = useNavigate();
  const qc = useQueryClient();
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', off);
    return () => document.removeEventListener('mousedown', off);
  }, [open]);
  const out = async () => {
    resetPlayback();
    await session.logout();
    qc.clear();
    nav('/login', { replace: true });
  };
  const item = 'block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-surface2';
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open} aria-label={`${initials(user.displayName)} account menu`} className="rounded-full ring-offset-2 ring-offset-bg hover:ring-2 hover:ring-line"><Avatar name={user.displayName} src={user.avatarUrl} size={36} /></button>
      {open && (
        <div role="menu" className="glass absolute right-0 z-40 mt-2 w-56 rounded-xl border border-line p-1 shadow-2xl" onClick={() => setOpen(false)}>
          <div className="px-3 py-2"><p className="truncate font-semibold">{user.displayName}</p><p className="truncate text-xs text-muted">{user.email}</p></div>
          <Link role="menuitem" className={item} to={`/user/${user.id}`}>Profile</Link>
          <Link role="menuitem" className={item} to="/settings">Settings</Link>
          <Link role="menuitem" className={item} to="/premium">{user.plan === 'free' ? 'Upgrade to Premium' : `Plan: ${user.plan}`}</Link>
          <button role="menuitem" className={cn(item, 'text-danger')} onClick={() => void out()}>Sign out</button>
        </div>
      )}
    </div>
  );
}

export function Layout() {
  useLiveNotifications();
  const { theme, toggle } = useTheme();
  const unread = useUnread(true).data ?? 0;
  const { queueOpen, setQueueOpen, queue } = usePlayer();
  const hasPlayer = queue.length > 0;
  return (
    <div className="flex h-full">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-[80] focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2">Skip to content</a>
      <aside className="hidden w-64 shrink-0 flex-col gap-1 border-r border-line bg-surface/60 p-4 md:flex" aria-label="Primary">
        <Link to="/" className="mb-4 flex items-center gap-2 px-2 text-xl font-black tracking-tight"><span className="brand-gradient grid size-8 place-items-center rounded-xl text-onbrand"><Icon name="music" size={18} /></span>SoundWave</Link>
        <nav className="flex flex-col gap-1">{NAV.map((n) => <NavLink key={n.to} to={n.to} end={n.to === '/'} className={link}><Icon name={n.icon} />{n.label}</NavLink>)}</nav>
        <p className="mt-5 px-3 text-xs font-bold uppercase tracking-widest text-muted">Social</p>
        <nav className="flex flex-col gap-1">{MORE.map((n) => <NavLink key={n.to} to={n.to} className={link}><Icon name={n.icon} />{n.label}</NavLink>)}</nav>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-2 px-4 py-3 md:px-8">
          <Link to="/" className="flex items-center gap-2 font-black md:hidden"><span className="brand-gradient grid size-8 place-items-center rounded-xl text-onbrand"><Icon name="music" size={16} /></span></Link>
          <div className="ml-auto flex items-center gap-1">
            <IconButton label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} onClick={toggle}><Icon name={theme === 'dark' ? 'sun' : 'moon'} /></IconButton>
            <Link to="/notifications" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} className="relative inline-flex size-9 items-center justify-center rounded-full text-muted hover:bg-surface2 hover:text-ink">
              <Icon name="bell" />{unread > 0 && <span className="brand-gradient absolute right-0.5 top-0.5 grid min-w-4 place-items-center rounded-full px-1 text-[10px] font-bold text-onbrand">{unread > 99 ? '99+' : unread}</span>}
            </Link>
            <UserMenu />
          </div>
        </header>
        <main id="main" tabIndex={-1} className={cn('scroll-y flex-1 px-4 pb-8 md:px-8', hasPlayer ? 'pb-48 md:pb-32' : 'pb-24 md:pb-8')}><Outlet /></main>
      </div>
      <PlayerBar />
      <FullPlayer />
      {queueOpen && <QueuePanel onClose={() => setQueueOpen(false)} />}
      <nav aria-label="Mobile" className="glass fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t border-line md:hidden">
        {NAV.map((n) => <NavLink key={n.to} to={n.to} end={n.to === '/'} className={({ isActive }) => cn('flex flex-col items-center gap-0.5 py-2 text-[11px] font-semibold', isActive ? 'text-brand' : 'text-muted')}><Icon name={n.icon} />{n.label.replace('Your ', '')}</NavLink>)}
      </nav>
      <Toaster />
    </div>
  );
}
