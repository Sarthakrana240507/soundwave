import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { session } from '@/auth/session';
import { useAuth } from '@/auth/store';
import { Button, Skeleton } from './ui';

export const Splash = () => <div className="grid h-full place-items-center"><Skeleton className="size-14 !rounded-2xl" /></div>;

export function GuestOnly() {
  const { user, ready } = useAuth();
  if (!ready) return <Splash />;
  if (user && (user.role === 'admin' || user.role === 'artist')) return <Navigate to="/" replace />;
  return <Outlet />;
}

/** Studio is for staff only. The server enforces roles on every endpoint; this just keeps everyone else out of the UI. */
export function RequireStaff() {
  const { user, ready } = useAuth();
  const loc = useLocation();
  if (!ready) return <Splash />;
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  if (user.role !== 'admin' && user.role !== 'artist') {
    return (
      <main className="grid h-full place-items-center px-4 text-center">
        <div className="max-w-sm space-y-3"><h1 className="text-2xl font-black">No access</h1><p className="text-muted">Studio is for SoundWave admins and artists. Your account ({user.email}) doesn't have either role.</p><Button variant="secondary" onClick={() => void session.logout()}>Sign out</Button></div>
      </main>
    );
  }
  return <Outlet />;
}

export function RequireRole({ role }: { role: 'admin' | 'artist' }) {
  const user = useAuth((s) => s.user);
  return user?.role === role ? <Outlet /> : <Navigate to="/" replace />;
}
