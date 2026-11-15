import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from '@/components/Layout';
import { GuestOnly, RequireAuth, Splash } from '@/components/guards';
import { ForgotPassword, Login, Register, ResetPassword, VerifyEmail } from '@/pages/auth';

const Home = lazy(() => import('@/pages/Home'));
const Search = lazy(() => import('@/pages/Search'));
const Detail = {
  Album: lazy(() => import('@/pages/Detail').then((m) => ({ default: m.AlbumPage }))),
  Artist: lazy(() => import('@/pages/Detail').then((m) => ({ default: m.ArtistPage }))),
  Genre: lazy(() => import('@/pages/Detail').then((m) => ({ default: m.GenrePage }))),
};
const Library = lazy(() => import('@/pages/Library'));
const PlaylistPage = lazy(() => import('@/pages/Playlist'));
const Social = {
  Profile: lazy(() => import('@/pages/Social').then((m) => ({ default: m.ProfilePage }))),
  Friends: lazy(() => import('@/pages/Social').then((m) => ({ default: m.FriendsPage }))),
  Notifications: lazy(() => import('@/pages/Social').then((m) => ({ default: m.NotificationsPage }))),
};
const Settings = lazy(() => import('@/pages/Settings'));
const Premium = lazy(() => import('@/pages/Premium'));
const Rooms = lazy(() => import('@/pages/Rooms'));
const RoomView = lazy(() => import('@/pages/RoomView'));

export default function App() {
  return (
    <Suspense fallback={<Splash />}>
      <Routes>
        <Route element={<GuestOnly />}>
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
        </Route>
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/verify-email" element={<VerifyEmail />} />
        <Route element={<RequireAuth />}>
          <Route element={<Layout />}>
            <Route index element={<Home />} />
            <Route path="search" element={<Search />} />
            <Route path="library" element={<Library />} />
            <Route path="album/:id" element={<Detail.Album />} />
            <Route path="artist/:id" element={<Detail.Artist />} />
            <Route path="genre/:id" element={<Detail.Genre />} />
            <Route path="playlist/:id" element={<PlaylistPage />} />
            <Route path="user/:id" element={<Social.Profile />} />
            <Route path="friends" element={<Social.Friends />} />
            <Route path="notifications" element={<Social.Notifications />} />
            <Route path="settings" element={<Settings />} />
            <Route path="premium" element={<Premium />} />
            <Route path="rooms" element={<Rooms />} />
            <Route path="rooms/:code" element={<RoomView />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
