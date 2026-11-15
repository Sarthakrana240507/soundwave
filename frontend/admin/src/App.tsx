import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Studio } from '@/components/Layout';
import { GuestOnly, RequireRole, RequireStaff, Splash } from '@/components/guards';
import Login from '@/pages/Login';

const Dashboard = lazy(() => import('@/pages/Dashboard'));
const Songs = lazy(() => import('@/pages/Songs'));
const MySongs = lazy(() => import('@/pages/Songs').then((m) => ({ default: () => <m.default mine /> })));
const Catalog = { Artists: lazy(() => import('@/pages/Catalog').then((m) => ({ default: m.Artists }))), Albums: lazy(() => import('@/pages/Catalog').then((m) => ({ default: m.Albums }))), MyAlbums: lazy(() => import('@/pages/Catalog').then((m) => ({ default: m.MyAlbums }))), Genres: lazy(() => import('@/pages/Catalog').then((m) => ({ default: m.Genres }))) };
const People = { Users: lazy(() => import('@/pages/People').then((m) => ({ default: m.Users }))), Reports: lazy(() => import('@/pages/People').then((m) => ({ default: m.Reports }))), Subscriptions: lazy(() => import('@/pages/People').then((m) => ({ default: m.Subscriptions }))), Audit: lazy(() => import('@/pages/People').then((m) => ({ default: m.Audit }))), Upload: lazy(() => import('@/pages/People').then((m) => ({ default: m.UploadPage }))), MyProfile: lazy(() => import('@/pages/People').then((m) => ({ default: m.MyProfile }))) };

export default function App() {
  return (
    <Suspense fallback={<Splash />}>
      <Routes>
        <Route element={<GuestOnly />}><Route path="/login" element={<Login />} /></Route>
        <Route element={<RequireStaff />}>
          <Route element={<Studio />}>
            <Route index element={<Dashboard />} />
            <Route element={<RequireRole role="admin" />}>
              <Route path="songs" element={<Songs />} />
              <Route path="upload" element={<People.Upload />} />
              <Route path="artists" element={<Catalog.Artists />} />
              <Route path="albums" element={<Catalog.Albums />} />
              <Route path="genres" element={<Catalog.Genres />} />
              <Route path="users" element={<People.Users />} />
              <Route path="reports" element={<People.Reports />} />
              <Route path="subscriptions" element={<People.Subscriptions />} />
              <Route path="audit" element={<People.Audit />} />
            </Route>
            <Route element={<RequireRole role="artist" />}>
              <Route path="my/songs" element={<MySongs />} />
              <Route path="my/upload" element={<People.Upload />} />
              <Route path="my/albums" element={<Catalog.MyAlbums />} />
              <Route path="my/profile" element={<People.MyProfile />} />
            </Route>
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
