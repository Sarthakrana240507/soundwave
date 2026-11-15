import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '@/auth/store';
import { Skeleton } from './ui';

export const Splash = () => <div className="grid h-full place-items-center"><Skeleton className="size-14 !rounded-2xl" /></div>;

export function RequireAuth() {
  const { user, ready } = useAuth();
  const loc = useLocation();
  if (!ready) return <Splash />;
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname + loc.search }} />;
  return <Outlet />;
}
export function GuestOnly() {
  const { user, ready } = useAuth();
  if (!ready) return <Splash />;
  if (user) return <Navigate to="/" replace />;
  return <Outlet />;
}
