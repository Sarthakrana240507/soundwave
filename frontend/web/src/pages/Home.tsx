import { Link } from 'react-router-dom';
import { qk, useDailyMix, useGenres, useList, useRecent, useRecommendations } from '@/api/hooks';
import type { Album, Artist, PlaylistBrief, Song } from '@/api/types';
import { ListSkeleton, MediaCard, Shelf, ShelfSkeleton } from '@/components/cards';
import { SongRow } from '@/components/songs';
import { EmptyState, QueryBoundary, Section } from '@/components/ui';
import { useAuth } from '@/auth/store';
import { usePlayer } from '@/player/store';

const greeting = () => { const h = new Date().getHours(); return h < 5 ? 'Still up' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; };

function Recent() {
  const q = useRecent();
  const play = usePlayer((s) => s.playQueue);
  return (
    <QueryBoundary q={q} skeleton={<ShelfSkeleton n={5} />} isEmpty={(d) => d.length === 0} empty={null}>
      {(d) => (
        <Section title="Continue listening">
          <Shelf>{d.map((r) => <MediaCard key={r.song.id} to={`/album/${r.song.album?.id ?? ''}`} id={r.song.id} title={r.song.title} subtitle={r.resumeAtSec ? `Resume at ${Math.floor(r.resumeAtSec / 60)}:${String(Math.floor(r.resumeAtSec % 60)).padStart(2, '0')}` : r.song.artist?.name} src={r.song.coverUrl ?? r.song.album?.coverUrl} onPlay={() => play([r.song], 0, 'home', r.resumeAtSec ?? 0)} />)}</Shelf>
        </Section>
      )}
    </QueryBoundary>
  );
}

function Mixes() {
  const q = useDailyMix();
  const play = usePlayer((s) => s.playQueue);
  return (
    <QueryBoundary q={q} skeleton={<ShelfSkeleton n={3} />} isEmpty={(d) => d.mixes.length === 0} empty={null}>
      {(d) => (
        <Section title="Made for you">
          <Shelf>{d.mixes.map((m) => <MediaCard key={m.id} to="#" id={m.id + d.date} title={m.name} subtitle={`${m.items.length} songs · refreshes daily`} onPlay={() => play(m.items.map((i) => i.song), 0, 'recommendation')} />)}</Shelf>
        </Section>
      )}
    </QueryBoundary>
  );
}

function Recommended() {
  const q = useRecommendations();
  return (
    <Section title="Recommended for you" action={q.data && <span className="text-xs text-muted">{q.data.strategy === 'cold_start_popular' ? 'Popular picks — listen more to personalise' : 'Based on your listening'}</span>}>
      <QueryBoundary q={q} skeleton={<ListSkeleton />} isEmpty={(d) => d.items.length === 0} empty={<EmptyState title="No recommendations yet" body="Play a few songs and we'll tailor this list." />}>
        {(d) => { const songs = d.items.map((i) => i.song); return <div role="list" aria-label="Recommended songs">{d.items.slice(0, 8).map((r, i) => <SongRow key={r.song.id} song={r.song} context={songs} contextIndex={i} source="recommendation" trailing={<span className="mr-2 hidden max-w-48 truncate text-xs text-muted lg:block" title={r.reasons.join(' · ')}>{r.reasons[0]}</span>} />)}</div>; }}
      </QueryBoundary>
    </Section>
  );
}

function Charts() {
  const q = useList<Song>(qk.songs({ sort: 'popular', limit: 10 }), '/songs', { sort: 'popular', limit: 10 });
  return (
    <Section title="Top charts">
      <QueryBoundary q={q} skeleton={<ListSkeleton />} isEmpty={(d) => d.length === 0} empty={<EmptyState title="No tracks yet" />}>
        {(d) => <div role="list" aria-label="Top charts">{d.map((s, i) => <SongRow key={s.id} song={s} index={i + 1} context={d} contextIndex={i} source="home" />)}</div>}
      </QueryBoundary>
    </Section>
  );
}

function RecentlyAdded() {
  const q = useList<Song>(qk.songs({ sort: 'new', limit: 8 }), '/songs', { sort: 'new', limit: 8 });
  return (
    <Section title="Recently added">
      <QueryBoundary q={q} skeleton={<ShelfSkeleton />} isEmpty={(d) => d.length === 0} empty={null}>
        {(d) => <Shelf>{d.map((s, i) => <MediaCard key={s.id} to={s.album ? `/album/${s.album.id}` : `/artist/${s.artist?.id}`} id={s.id} title={s.title} subtitle={s.artist?.name} src={s.coverUrl ?? s.album?.coverUrl} onPlay={() => usePlayer.getState().playQueue(d, i, 'home')} />)}</Shelf>}
      </QueryBoundary>
    </Section>
  );
}

function NewAlbums() {
  const q = useList<Album>(qk.albums({ limit: 12 }), '/albums', { limit: 12 });
  return (
    <Section title="New releases">
      <QueryBoundary q={q} skeleton={<ShelfSkeleton />} isEmpty={(d) => d.length === 0} empty={null}>
        {(d) => <Shelf>{d.map((a) => <MediaCard key={a.id} to={`/album/${a.id}`} id={a.id} title={a.title} subtitle={`${new Date(a.releaseDate).getFullYear()} · ${a.artist?.name ?? ''}`} src={a.coverUrl} />)}</Shelf>}
      </QueryBoundary>
    </Section>
  );
}

function PopularArtists() {
  const q = useList<Artist>(['artists', 'popular'], '/artists', { limit: 12 });
  return (
    <Section title="Popular artists">
      <QueryBoundary q={q} skeleton={<ShelfSkeleton />} isEmpty={(d) => d.length === 0} empty={null}>
        {(d) => <Shelf>{d.map((a) => <MediaCard key={a.id} to={`/artist/${a.id}`} id={a.id} title={a.name} subtitle={a.verified ? 'Verified artist' : 'Artist'} src={a.imageUrl} round />)}</Shelf>}
      </QueryBoundary>
    </Section>
  );
}

function Featured() {
  const q = useList<PlaylistBrief>(qk.playlists('featured'), '/playlists', { scope: 'featured', limit: 12 });
  return (
    <QueryBoundary q={q} skeleton={<ShelfSkeleton n={4} />} isEmpty={(d) => d.length === 0} empty={null}>
      {(d) => <Section title="Featured playlists"><Shelf>{d.map((p) => <MediaCard key={p.id} to={`/playlist/${p.id}`} id={p.id} title={p.name} subtitle={`${p.trackCount} songs`} src={p.coverUrl} />)}</Shelf></Section>}
    </QueryBoundary>
  );
}

function Genres() {
  const q = useGenres();
  return (
    <QueryBoundary q={q} skeleton={<ShelfSkeleton n={4} />} isEmpty={(d) => d.length === 0} empty={null}>
      {(d) => (
        <Section title="Explore genres">
          <div className="flex flex-wrap gap-2">{d.map((g) => <Link key={g.id} to={`/genre/${g.id}`} className="rounded-full border border-line bg-surface px-4 py-2 text-sm font-semibold hover:bg-surface2" style={g.color ? { borderColor: g.color } : undefined}>{g.name}</Link>)}</div>
        </Section>
      )}
    </QueryBoundary>
  );
}

export default function Home() {
  const user = useAuth((s) => s.user)!;
  return (
    <div className="mx-auto max-w-screen-xl space-y-8 pt-2">
      <h1 className="text-3xl font-black tracking-tight">{greeting()}, {user.displayName.split(' ')[0]}</h1>
      <Recent /><Mixes /><Recommended /><Charts /><RecentlyAdded /><NewAlbums /><PopularArtists /><Featured /><Genres />
    </div>
  );
}
