import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useCursorList, useGenres } from '@/api/hooks';
import { readableOn } from '@/lib/format';
import type { Album, Artist, PlaylistBrief, PublicUser, Song, Genre } from '@/api/types';
import { ListSkeleton, MediaCard, Shelf } from '@/components/cards';
import { Icon } from '@/components/icons';
import { SongList } from '@/components/songs';
import { Avatar, Button, EmptyState, ErrorState, IconButton, Section, toast } from '@/components/ui';
import { get, send } from '@/lib/api';
import { cn } from '@/lib/cn';

const TYPES = ['all', 'song', 'artist', 'album', 'playlist', 'user'] as const;
type SType = (typeof TYPES)[number];
const LABEL: Record<SType, string> = { all: 'All', song: 'Songs', artist: 'Artists', album: 'Albums', playlist: 'Playlists', user: 'People' };

function useDebounced<T>(v: T, ms: number) {
  const [d, setD] = useState(v);
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return d;
}

interface SpeechRecognitionLike { lang: string; interimResults: boolean; start(): void; stop(): void; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onerror: (() => void) | null; onend: (() => void) | null }
const Recognition = (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike }).SpeechRecognition ?? (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike }).webkitSpeechRecognition;

function Results({ q, type, sort }: { q: string; type: SType; sort: string }) {
  const all = useQuery({ queryKey: ['search', 'all', q], enabled: type === 'all', queryFn: async () => (await get<{ songs: Song[]; artists: Artist[]; albums: Album[]; playlists: PlaylistBrief[]; users: PublicUser[]; genres: Genre[] }>('/search', { q, type: 'all', limit: 6 })).data });
  const one = useCursorList<Song | Artist | Album | PlaylistBrief | PublicUser>(['search', type, q, sort], '/search', { q, type, sort, limit: 20 }, type !== 'all');
  // single-type responses are shaped { songs: [...] }; unwrap the first (only) key
  const items = useMemo(() => (type === 'all' ? [] : one.data?.pages.flatMap((p) => ((Object.values(p.data as unknown as Record<string, unknown[]>)[0] ?? []) as (Song | Artist | Album | PlaylistBrief | PublicUser)[])) ?? []), [one.data, type]);

  if (type === 'all') {
    if (all.isLoading) return <ListSkeleton />;
    if (all.isError) return <ErrorState error={all.error} onRetry={() => void all.refetch()} />;
    const d = all.data!;
    const total = d.songs.length + d.artists.length + d.albums.length + d.playlists.length + d.users.length + d.genres.length;
    if (!total) return <EmptyState title={`No results for “${q}”`} body="Check the spelling or try fewer words." />;
    return (
      <div className="space-y-8">
        {d.songs.length > 0 && <Section title="Songs"><SongList songs={d.songs} source="search" /></Section>}
        {d.artists.length > 0 && <Section title="Artists"><Shelf>{d.artists.map((a) => <MediaCard key={a.id} to={`/artist/${a.id}`} id={a.id} title={a.name} subtitle="Artist" src={a.imageUrl} round />)}</Shelf></Section>}
        {d.albums.length > 0 && <Section title="Albums"><Shelf>{d.albums.map((a) => <MediaCard key={a.id} to={`/album/${a.id}`} id={a.id} title={a.title} subtitle={a.artist?.name} src={a.coverUrl} />)}</Shelf></Section>}
        {d.playlists.length > 0 && <Section title="Playlists"><Shelf>{d.playlists.map((p) => <MediaCard key={p.id} to={`/playlist/${p.id}`} id={p.id} title={p.name} subtitle={`${p.trackCount} songs`} src={p.coverUrl} />)}</Shelf></Section>}
        {d.genres.length > 0 && <Section title="Genres"><div className="flex flex-wrap gap-2">{d.genres.map((g) => <Link key={g.id} to={`/genre/${g.id}`} className="rounded-full border border-line bg-surface px-4 py-2 text-sm font-semibold hover:bg-surface2">{g.name}</Link>)}</div></Section>}
        {d.users.length > 0 && <Section title="People"><PeopleList users={d.users} /></Section>}
      </div>
    );
  }
  if (one.isLoading) return <ListSkeleton />;
  if (one.isError) return <ErrorState error={one.error} onRetry={() => void one.refetch()} />;
  if (!items.length) return <EmptyState title={`No ${LABEL[type].toLowerCase()} found`} body="Try a different spelling." />;
  return (
    <div className="space-y-4">
      {type === 'song' && <SongList songs={items as Song[]} source="search" />}
      {type === 'artist' && <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">{(items as Artist[]).map((a) => <MediaCard key={a.id} to={`/artist/${a.id}`} id={a.id} title={a.name} subtitle="Artist" src={a.imageUrl} round />)}</div>}
      {type === 'album' && <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">{(items as Album[]).map((a) => <MediaCard key={a.id} to={`/album/${a.id}`} id={a.id} title={a.title} subtitle={a.artist?.name} src={a.coverUrl} />)}</div>}
      {type === 'playlist' && <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">{(items as PlaylistBrief[]).map((p) => <MediaCard key={p.id} to={`/playlist/${p.id}`} id={p.id} title={p.name} subtitle={`${p.trackCount} songs`} src={p.coverUrl} />)}</div>}
      {type === 'user' && <PeopleList users={items as PublicUser[]} />}
      {one.hasNextPage && <div className="flex justify-center"><Button variant="secondary" onClick={() => void one.fetchNextPage()} loading={one.isFetchingNextPage}>Load more</Button></div>}
    </div>
  );
}

function PeopleList({ users }: { users: PublicUser[] }) {
  return <ul className="grid gap-2 sm:grid-cols-2">{users.map((u) => <li key={u.id}><Link to={`/user/${u.id}`} className="flex items-center gap-3 rounded-xl bg-surface p-3 hover:bg-surface2"><Avatar name={u.displayName} src={u.avatarUrl} /><span className="min-w-0"><span className="block truncate font-semibold">{u.displayName}</span>{u.username && <span className="text-sm text-muted">@{u.username}</span>}</span></Link></li>)}</ul>;
}

function Landing({ onPick }: { onPick: (q: string) => void }) {
  const recent = useQuery({ queryKey: ['search', 'recent'], queryFn: async () => (await get<string[]>('/search/recent')).data });
  const trending = useQuery({ queryKey: ['search', 'trending'], queryFn: async () => (await get<{ query: string; searchers: number }[]>('/search/trending')).data });
  const genres = useGenres();
  const clear = async () => { try { await send('delete', '/search/recent'); void recent.refetch(); } catch { toast.error('Could not clear history'); } };
  return (
    <div className="space-y-8">
      {recent.data && recent.data.length > 0 && <Section title="Recent searches" action={<button className="text-sm text-muted hover:text-ink" onClick={() => void clear()}>Clear</button>}><div className="flex flex-wrap gap-2">{recent.data.map((r) => <button key={r} onClick={() => onPick(r)} className="rounded-full bg-surface px-4 py-2 text-sm hover:bg-surface2">{r}</button>)}</div></Section>}
      {trending.data && trending.data.length > 0 && <Section title="Trending searches"><div className="flex flex-wrap gap-2">{trending.data.map((t) => <button key={t.query} onClick={() => onPick(t.query)} className="rounded-full border border-line px-4 py-2 text-sm hover:bg-surface2">🔥 {t.query}</button>)}</div></Section>}
      <Section title="Browse all">
        {genres.isLoading ? <ListSkeleton n={3} /> : genres.isError ? <ErrorState error={genres.error} onRetry={() => void genres.refetch()} /> : !genres.data?.length ? <EmptyState title="Nothing to browse yet" /> : (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{genres.data.map((g) => <Link key={g.id} to={`/genre/${g.id}`} className="brand-gradient grid h-24 content-end rounded-2xl p-3 text-lg font-black text-onbrand" style={g.color ? { background: g.color, color: readableOn(g.color) } : undefined}>{g.name}</Link>)}</div>
        )}
      </Section>
    </div>
  );
}

export default function Search() {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [input, setInput] = useState(params.get('q') ?? '');
  const [type, setType] = useState<SType>('all');
  const [sort, setSort] = useState('relevance');
  const [focus, setFocus] = useState(false);
  const [listening, setListening] = useState(false);
  const q = useDebounced(input.trim(), 300);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { setParams(q ? { q } : {}, { replace: true }); }, [q, setParams]);
  const suggestions = useQuery({ queryKey: ['search', 'suggest', q], enabled: focus && q.length > 0, staleTime: 30_000, queryFn: async () => (await get<{ text: string; kind: string }[]>('/search/suggestions', { q })).data });
  const submit = (text: string) => { setInput(text); setFocus(false); if (text.trim()) void get('/search', { q: text.trim(), type: 'all', limit: 1, save: true }).then(() => qc.invalidateQueries({ queryKey: ['search', 'recent'] })).catch(() => undefined); };
  const voice = () => {
    if (!Recognition) return toast.info('Voice search isn’t supported in this browser.');
    const r = new Recognition();
    r.lang = navigator.language; r.interimResults = false;
    r.onresult = (e) => { const t = e.results[0]?.[0]?.transcript; if (t) submit(t); };
    r.onerror = () => toast.error('Couldn’t hear that. Try again.');
    r.onend = () => setListening(false);
    setListening(true); r.start();
  };
  return (
    <div className="mx-auto max-w-screen-xl space-y-6 pt-2">
      <h1 className="sr-only">Search</h1>
      <div className="relative max-w-2xl">
        <form role="search" onSubmit={(e) => { e.preventDefault(); submit(input); }} className="flex items-center gap-2 rounded-full border border-line bg-surface px-4 focus-within:border-brand">
          <Icon name="search" className="text-muted" />
          <input ref={inputRef} type="search" value={input} onChange={(e) => setInput(e.target.value)} onFocus={() => setFocus(true)} onBlur={() => setTimeout(() => setFocus(false), 150)} placeholder="What do you want to listen to?" aria-label="Search" autoComplete="off" maxLength={100} className="min-w-0 flex-1 bg-transparent py-3 outline-none" />
          {Recognition && <IconButton type="button" label={listening ? 'Listening…' : 'Search by voice'} onClick={voice} className={cn(listening && 'animate-pulse text-brand')}><Icon name="mic" /></IconButton>}
        </form>
        {focus && suggestions.data && suggestions.data.length > 0 && (
          <ul role="listbox" aria-label="Suggestions" className="glass absolute z-30 mt-2 w-full overflow-hidden rounded-2xl border border-line p-1 shadow-2xl">
            {suggestions.data.map((s) => <li key={`${s.kind}-${s.text}`} role="option" aria-selected={false}><button onMouseDown={(e) => e.preventDefault()} onClick={() => submit(s.text)} className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left hover:bg-surface2"><span className="truncate">{s.text}</span><span className="text-xs text-muted">{s.kind}</span></button></li>)}
          </ul>
        )}
      </div>
      {q ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2" role="tablist" aria-label="Result type">{TYPES.map((t) => <button key={t} role="tab" aria-selected={type === t} onClick={() => setType(t)} className={cn('rounded-full px-4 py-1.5 text-sm font-semibold', type === t ? 'brand-gradient text-onbrand' : 'bg-surface hover:bg-surface2')}>{LABEL[t]}</button>)}</div>
            {type !== 'all' && <label className="flex items-center gap-2 text-sm text-muted">Sort <select value={sort} onChange={(e) => setSort(e.target.value)} className="rounded-lg border border-line bg-surface2 px-2 py-1 text-ink"><option value="relevance">Relevance</option><option value="popular">Most popular</option><option value="new">Newest</option></select></label>}
          </div>
          <Results q={q} type={type} sort={sort} />
        </>
      ) : <Landing onPick={(t) => { setInput(t); inputRef.current?.focus(); }} />}
    </div>
  );
}
