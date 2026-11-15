import { useParams } from 'react-router-dom';
import { Link } from 'react-router-dom';
import { useAlbum, useArtist, useCursorList, useFollowArtist, useGenres, useLikedIds, useToggleLike } from '@/api/hooks';
import type { Song } from '@/api/types';
import { ListSkeleton, MediaCard, Shelf } from '@/components/cards';
import { Icon } from '@/components/icons';
import { SongList } from '@/components/songs';
import { Button, Cover, EmptyState, ErrorState, IconButton, QueryBoundary, Section, Skeleton, toast } from '@/components/ui';
import { get, toApiError } from '@/lib/api';
import { fmtCount, fmtDuration } from '@/lib/format';
import { usePlayer } from '@/player/store';

function Hero({ id, title, kicker, meta, cover, round, children }: { id: string; title: string; kicker: string; meta: React.ReactNode; cover?: string | null; round?: boolean; children?: React.ReactNode }) {
  return (
    <header className="flex flex-col items-center gap-5 pt-4 text-center sm:flex-row sm:items-end sm:text-left">
      <div className="w-44 shrink-0 sm:w-52"><Cover id={id} src={cover} title={title} round={round} className="shadow-2xl" /></div>
      <div className="min-w-0 space-y-2">
        <p className="text-xs font-bold uppercase tracking-widest text-muted">{kicker}</p>
        <h1 className="text-balance text-4xl font-black tracking-tight sm:text-6xl">{title}</h1>
        <div className="text-sm text-muted">{meta}</div>
        {children}
      </div>
    </header>
  );
}
const HeroSkeleton = () => <div className="flex items-end gap-5 pt-4"><Skeleton className="size-52" /><div className="flex-1 space-y-3"><Skeleton className="h-4 w-20" /><Skeleton className="h-12 w-2/3" /><Skeleton className="h-4 w-1/3" /></div></div>;

export function AlbumPage() {
  const { id = '' } = useParams();
  const q = useAlbum(id);
  const play = usePlayer((s) => s.playQueue);
  const toggle = useToggleLike();
  return (
    <div className="mx-auto max-w-screen-lg space-y-6">
      <QueryBoundary q={q} skeleton={<><HeroSkeleton /><ListSkeleton /></>}>
        {(a) => {
          const tracks = a.tracks ?? [];
          const share = async () => { try { const { data } = await get<{ url: string }>(`/albums/${a.id}/share`); await navigator.clipboard.writeText(data.url); toast.ok('Link copied'); } catch (e) { toast.error(toApiError(e).message); } };
          return (
            <>
              <Hero id={a.id} title={a.title} kicker={a.type} cover={a.coverUrl} meta={<>{a.artist && <Link to={`/artist/${a.artist.id}`} className="font-semibold text-ink hover:underline">{a.artist.name}</Link>} · {new Date(a.releaseDate).getFullYear()} · {a.trackCount} songs · {fmtDuration(a.durationSec)}</>}>
                <div className="flex items-center justify-center gap-2 pt-2 sm:justify-start">
                  <Button onClick={() => play(tracks, 0, `album ${a.title}`)} disabled={!tracks.length}><Icon name="play" size={16} />Play</Button>
                  <Button variant="secondary" onClick={() => toggle.mutate({ id: a.id, liked: false, type: 'album' }, { onSuccess: () => toast.ok('Album saved to your library'), onError: (e) => toast.error(toApiError(e).message) })}>Save album</Button>
                  <IconButton label="Copy album link" onClick={() => void share()}><Icon name="share" /></IconButton>
                </div>
              </Hero>
              {tracks.length ? <SongList songs={tracks} source={`album ${a.title}`} numbered showArtwork={false} /> : <EmptyState title="No tracks yet" body="This album has no approved tracks." />}
            </>
          );
        }}
      </QueryBoundary>
    </div>
  );
}

export function ArtistPage() {
  const { id = '' } = useParams();
  const q = useArtist(id);
  const follow = useFollowArtist();
  const play = usePlayer((s) => s.playQueue);
  return (
    <div className="mx-auto max-w-screen-lg space-y-8">
      <QueryBoundary q={q} skeleton={<><HeroSkeleton /><ListSkeleton /></>}>
        {(a) => {
          const popular = a.popularSongs ?? [];
          return (
            <>
              <Hero id={a.id} title={a.name} kicker={a.verified ? '✔ Verified artist' : 'Artist'} cover={a.imageUrl} round meta={<>{fmtCount(a.monthlyListeners)} monthly listeners · {fmtCount(a.followerCount)} followers</>}>
                <div className="flex items-center justify-center gap-2 pt-2 sm:justify-start">
                  <Button onClick={() => play(popular, 0, `artist ${a.name}`)} disabled={!popular.length}><Icon name="play" size={16} />Play</Button>
                  <Button variant="secondary" aria-pressed={a.isFollowing} loading={follow.isPending} onClick={() => follow.mutate({ id: a.id, following: !!a.isFollowing }, { onError: (e) => toast.error(toApiError(e).message) })}>{a.isFollowing ? 'Following' : 'Follow'}</Button>
                </div>
              </Hero>
              {a.bio && <p className="max-w-2xl text-sm leading-relaxed text-muted">{a.bio}</p>}
              <Section title="Popular">{popular.length ? <SongList songs={popular} source={`artist ${a.name}`} numbered /> : <EmptyState title="No songs yet" />}</Section>
              {(a.albums?.length ?? 0) > 0 && <Section title="Albums"><Shelf>{a.albums!.map((al) => <MediaCard key={al.id} to={`/album/${al.id}`} id={al.id} title={al.title} subtitle={String(new Date(al.releaseDate).getFullYear())} src={al.coverUrl} />)}</Shelf></Section>}
            </>
          );
        }}
      </QueryBoundary>
    </div>
  );
}

export function GenrePage() {
  const { id = '' } = useParams();
  const genres = useGenres();
  const list = useCursorList<Song>(['songs', 'genre', id], '/songs', { genreId: id, sort: 'popular', limit: 20 });
  const name = genres.data?.find((g) => g.id === id)?.name ?? 'Genre';
  const liked = useLikedIds();
  void liked;
  return (
    <div className="mx-auto max-w-screen-lg space-y-6 pt-2">
      <h1 className="text-4xl font-black tracking-tight">{name}</h1>
      {list.isLoading ? <ListSkeleton /> : list.isError ? <ErrorState error={list.error} onRetry={() => void list.refetch()} /> : !list.items.length ? <EmptyState title="Nothing here yet" body="No approved songs in this genre." /> : (
        <>
          <SongList songs={list.items} source={`genre ${name}`} numbered />
          {list.hasNextPage && <div className="flex justify-center"><Button variant="secondary" loading={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>Load more</Button></div>}
        </>
      )}
    </div>
  );
}

