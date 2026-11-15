import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { qk, useCursorList, useProfile } from '@/api/hooks';
import type { ActivityItem, AppNotification, PlaylistBrief } from '@/api/types';
import { ListSkeleton, MediaCard, Shelf } from '@/components/cards';
import { Avatar, Button, EmptyState, ErrorState, QueryBoundary, Section, Skeleton, toast } from '@/components/ui';
import { useAuth } from '@/auth/store';
import { get, send, toApiError } from '@/lib/api';
import { fmtCount, timeAgo } from '@/lib/format';

const VERB: Record<string, string> = { played: 'listened to', liked: 'liked', followed: 'started following', created_playlist: 'created the playlist', shared: 'shared', joined_room: 'joined a room' };
const hrefFor = (t: ActivityItem['target']) => ({ song: '', album: `/album/${t.id}`, artist: `/artist/${t.id}`, playlist: `/playlist/${t.id}`, user: `/user/${t.id}`, room: '' }[t.type] ?? '');

function ActivityList({ items }: { items: ActivityItem[] }) {
  return (
    <ul className="space-y-2">
      {items.map((a) => {
        const href = hrefFor(a.target);
        return (
          <li key={a.id} className="flex items-center gap-3 rounded-xl bg-surface p-3">
            <Link to={`/user/${a.user.id}`}><Avatar name={a.user.displayName} src={a.user.avatarUrl} /></Link>
            <p className="min-w-0 flex-1 text-sm">
              <Link to={`/user/${a.user.id}`} className="font-semibold hover:underline">{a.user.displayName}</Link> {VERB[a.type] ?? a.type}{' '}
              {href ? <Link to={href} className="font-semibold text-brand hover:underline">{a.target.title}</Link> : <b>{a.target.title}</b>}
              {a.target.subtitle && <span className="text-muted"> · {a.target.subtitle}</span>}
            </p>
            <time className="shrink-0 text-xs text-muted" dateTime={a.at}>{timeAgo(a.at)}</time>
          </li>
        );
      })}
    </ul>
  );
}

export function ProfilePage() {
  const { id = '' } = useParams();
  const me = useAuth((s) => s.user)!;
  const q = useProfile(id);
  const qc = useQueryClient();
  const follow = useMutation({
    mutationFn: (following: boolean) => send(following ? 'delete' : 'post', `/users/${id}/follow`),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.profile(id) }),
    onError: (e) => toast.error(toApiError(e).message),
  });
  const playlists = useQuery({ queryKey: ['user-playlists', id], enabled: q.data ? !q.data.locked : false, queryFn: async () => (await get<PlaylistBrief[]>(`/users/${id}/playlists`)).data });
  const activity = useCursorList<ActivityItem>(['user-activity', id], `/users/${id}/activity`, { limit: 10 }, q.data ? !q.data.locked : false);
  return (
    <div className="mx-auto max-w-screen-md space-y-8 pt-4">
      <QueryBoundary q={q} skeleton={<div className="flex items-center gap-5"><Skeleton className="size-28 !rounded-full" /><div className="flex-1 space-y-3"><Skeleton className="h-8 w-1/2" /><Skeleton className="h-4 w-1/3" /></div></div>}>
        {(p) => (
          <>
            <header className="flex flex-col items-center gap-5 text-center sm:flex-row sm:text-left">
              <Avatar name={p.displayName} src={p.avatarUrl} size={112} />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-xs font-bold uppercase tracking-widest text-muted">Profile</p>
                <h1 className="truncate text-4xl font-black tracking-tight">{p.displayName}</h1>
                {p.username && <p className="text-muted">@{p.username}</p>}
                {!p.locked && <p className="text-sm text-muted">{fmtCount(p.followerCount ?? 0)} followers · {fmtCount(p.followingCount ?? 0)} following</p>}
                {p.bio && <p className="pt-1 text-sm">{p.bio}</p>}
              </div>
              {p.isSelf ? <Link to="/settings"><Button variant="secondary">Edit profile</Button></Link> : <Button variant={p.isFollowing ? 'secondary' : 'primary'} loading={follow.isPending} aria-pressed={p.isFollowing} onClick={() => follow.mutate(p.isFollowing)}>{p.isFollowing ? 'Following' : 'Follow'}</Button>}
            </header>
            {p.locked ? <EmptyState title="This profile is private" body="Follow this person to see their playlists and activity." /> : (
              <>
                <Section title="Public playlists">
                  {playlists.isLoading ? <ListSkeleton n={2} /> : playlists.isError ? <ErrorState error={playlists.error} onRetry={() => void playlists.refetch()} /> : !playlists.data?.length ? <EmptyState title="No public playlists" /> : <Shelf>{playlists.data.map((pl) => <MediaCard key={pl.id} to={`/playlist/${pl.id}`} id={pl.id} title={pl.name} subtitle={`${pl.trackCount} songs`} src={pl.coverUrl} />)}</Shelf>}
                </Section>
                <Section title="Recent activity">
                  {activity.isLoading ? <ListSkeleton n={3} /> : activity.isError ? <ErrorState error={activity.error} onRetry={() => void activity.refetch()} /> : !activity.items.length ? <EmptyState title="Nothing to show" body={p.isSelf || me.id === p.id ? 'Your listening activity shows here.' : 'Activity may be hidden by their privacy settings.'} /> : <ActivityList items={activity.items} />}
                </Section>
              </>
            )}
          </>
        )}
      </QueryBoundary>
    </div>
  );
}

export function FriendsPage() {
  const q = useCursorList<ActivityItem>(qk.feed, '/social/feed', { limit: 25 });
  return (
    <div className="mx-auto max-w-screen-md space-y-6 pt-2">
      <h1 className="text-3xl font-black tracking-tight">Friend Activity</h1>
      {q.isLoading ? <ListSkeleton /> : q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : !q.items.length ? <EmptyState title="It's quiet here" body="Follow people to see what they're listening to. Anyone can hide their activity in Settings." action={<Link to="/search"><Button>Find people</Button></Link>} /> : (
        <><ActivityList items={q.items} />{q.hasNextPage && <div className="flex justify-center"><Button variant="secondary" loading={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>Load more</Button></div>}</>
      )}
    </div>
  );
}

export function NotificationsPage() {
  const qc = useQueryClient();
  const q = useCursorList<AppNotification>(qk.notifications, '/notifications', { limit: 25 });
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: qk.notifications }), qc.invalidateQueries({ queryKey: qk.unread })]);
  const read = useMutation({ mutationFn: (id: string) => send('patch', `/notifications/${id}/read`), onSuccess: refresh });
  const readAll = useMutation({ mutationFn: () => send('patch', '/notifications/read-all'), onSuccess: refresh, onError: (e) => toast.error(toApiError(e).message) });
  const target = (n: AppNotification) => n.data?.playlistId ? `/playlist/${n.data.playlistId}` : n.data?.roomCode ? `/rooms/${n.data.roomCode}` : n.data?.userId ? `/user/${n.data.userId}` : n.data?.artistId ? `/artist/${n.data.artistId}` : null;
  return (
    <div className="mx-auto max-w-screen-md space-y-6 pt-2">
      <div className="flex items-center justify-between"><h1 className="text-3xl font-black tracking-tight">Notifications</h1><Button variant="secondary" size="sm" onClick={() => readAll.mutate()} loading={readAll.isPending}>Mark all read</Button></div>
      {q.isLoading ? <ListSkeleton /> : q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : !q.items.length ? <EmptyState title="You're all caught up" body="New releases, followers and invitations will appear here." /> : (
        <>
          <ul className="space-y-2">{q.items.map((n) => {
            const to = target(n);
            const body = <><p className="font-semibold">{n.title}</p>{n.body && <p className="text-sm text-muted">{n.body}</p>}</>;
            return (
              <li key={n.id} className={`flex items-start gap-3 rounded-xl p-3 ${n.read ? 'bg-surface' : 'bg-surface2 ring-1 ring-brand/40'}`}>
                {!n.read && <span aria-label="Unread" className="brand-gradient mt-1.5 size-2.5 shrink-0 rounded-full" />}
                <div className="min-w-0 flex-1">{to ? <Link to={to} onClick={() => !n.read && read.mutate(n.id)}>{body}</Link> : body}<time className="text-xs text-muted" dateTime={n.createdAt}>{timeAgo(n.createdAt)}</time></div>
                {!n.read && <button className="text-xs text-muted hover:text-ink" onClick={() => read.mutate(n.id)}>Mark read</button>}
              </li>
            );
          })}</ul>
          {q.hasNextPage && <div className="flex justify-center"><Button variant="secondary" loading={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>Load more</Button></div>}
        </>
      )}
    </div>
  );
}
