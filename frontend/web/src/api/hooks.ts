import { useMemo } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { get, send } from '@/lib/api';
import type * as T from './types';

/** Cursor-paginated list as an infinite query; `pages` flatten to one array via `flat()`. */
export function useCursorList<I>(key: QueryKey, url: string, params: object = {}, enabled = true) {
  const q = useInfiniteQuery({
    queryKey: key,
    enabled,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) => get<I[]>(url, { ...params, ...(pageParam ? { cursor: pageParam } : {}) }),
    getNextPageParam: (last) => last.meta?.nextCursor ?? undefined,
  });
  return { ...q, items: q.data?.pages.flatMap((p) => p.data) ?? [] };
}

export const qk = {
  songs: (p: object = {}) => ['songs', p] as const,
  song: (id: string) => ['song', id] as const,
  album: (id: string) => ['album', id] as const,
  albums: (p: object = {}) => ['albums', p] as const,
  artist: (id: string) => ['artist', id] as const,
  artists: ['artists'] as const,
  genres: ['genres'] as const,
  playlists: (scope: string) => ['playlists', scope] as const,
  playlist: (id: string) => ['playlist', id] as const,
  library: ['library'] as const,
  liked: ['liked-songs'] as const,
  recs: ['recs'] as const,
  mixes: ['daily-mix'] as const,
  recent: ['history-recent'] as const,
  notifications: ['notifications'] as const,
  unread: ['unread'] as const,
  profile: (id: string) => ['profile', id] as const,
  feed: ['feed'] as const,
  sessions: ['sessions'] as const,
  plans: ['plans'] as const,
  mySub: ['my-sub'] as const,
};

export const useGenres = () => useQuery({ queryKey: qk.genres, queryFn: async () => (await get<T.Genre[]>('/genres')).data, staleTime: 5 * 60_000 });
export const useRecommendations = () => useQuery({ queryKey: qk.recs, queryFn: async () => (await get<{ strategy: string; items: T.RecItem[] }>('/recommendations', { limit: 20, tzOffsetMin: -new Date().getTimezoneOffset() })).data, staleTime: 60_000 });
export const useDailyMix = () => useQuery({ queryKey: qk.mixes, queryFn: async () => (await get<{ date: string; mixes: { id: string; name: string; items: T.RecItem[] }[] }>('/recommendations/daily-mix', { tzOffsetMin: -new Date().getTimezoneOffset() })).data, staleTime: 5 * 60_000 });
export const useRecent = () => useQuery({ queryKey: qk.recent, queryFn: async () => (await get<{ song: T.Song; playedAt: string; resumeAtSec: number | null }[]>('/history/recent')).data });
export const useAlbum = (id: string) => useQuery({ queryKey: qk.album(id), queryFn: async () => (await get<T.Album>(`/albums/${id}`)).data });
export const useArtist = (id: string) => useQuery({ queryKey: qk.artist(id), queryFn: async () => (await get<T.Artist>(`/artists/${id}`)).data });
export const useSongDetail = (id: string | undefined) => useQuery({ queryKey: qk.song(id ?? ''), enabled: !!id, queryFn: async () => (await get<T.Song>(`/songs/${id}`)).data, staleTime: 10 * 60_000 });
export const useLibrary = () => useQuery({ queryKey: qk.library, queryFn: async () => (await get<{ likedSongs: number; savedAlbums: number; followedArtists: number; playlists: number; followedPlaylists: number }>('/library')).data });
export const usePlaylist = (id: string) => useQuery({ queryKey: qk.playlist(id), queryFn: async () => (await get<T.Playlist>(`/playlists/${id}`)).data });
export const usePlans = () => useQuery({ queryKey: qk.plans, queryFn: async () => (await get<T.PlanInfo[]>('/subscriptions/plans')).data, staleTime: 10 * 60_000 });
export const useMySub = () => useQuery({ queryKey: qk.mySub, queryFn: async () => (await get<{ plan: string; entitlements: T.PlanInfo['entitlements']; checkoutPlans: string[]; billing?: { demo?: boolean; provider: 'razorpay' | 'stripe' | null; currency: 'INR' | 'USD'; manage: 'portal' | 'cancel' | null }; subscription: { status: string; currentPeriodEnd: string | null; cancelsAtPeriodEnd?: boolean } | null }>('/subscriptions/me')).data });
export const useProfile = (id: string) => useQuery({ queryKey: qk.profile(id), queryFn: async () => (await get<T.Profile>(`/users/${id}`)).data });
export const useUnread = (enabled: boolean) => useQuery({ queryKey: qk.unread, enabled, refetchInterval: 60_000, queryFn: async () => (await get<{ unread: number }>('/notifications/unread-count')).data.unread });

/** All liked song ids (paged, capped at 2000) so hearts are right for any song, not just the first page. */
export const LIKED_IDS = ['liked-ids'] as const;
export function useLikedIds() {
  const q = useQuery({
    queryKey: LIKED_IDS,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const ids: string[] = [];
      let cursor: string | undefined;
      for (let i = 0; i < 40; i++) {
        const r = await get<T.Song[]>('/library/liked-songs', { limit: 50, ...(cursor ? { cursor } : {}) });
        ids.push(...r.data.map((x) => x.id));
        cursor = r.meta?.nextCursor ?? undefined;
        if (!cursor) break;
      }
      return ids;
    },
  });
  return useMemo(() => new Set(q.data ?? []), [q.data]);
}

export function useInvalidate() {
  const qc = useQueryClient();
  return (...keys: QueryKey[]) => Promise.all(keys.map((k) => qc.invalidateQueries({ queryKey: k })));
}

export function useToggleLike() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, liked, type = 'song' }: { id: string; liked: boolean; type?: 'song' | 'album' }) =>
      liked ? send('delete', `/library/likes/${type}/${id}`) : send('post', '/library/likes', { targetType: type, targetId: id }),
    // optimistic: flip the heart immediately, roll back if the server refuses
    onMutate: async ({ id, liked, type = 'song' }) => {
      if (type !== 'song') return {};
      await qc.cancelQueries({ queryKey: LIKED_IDS });
      const prev = qc.getQueryData<string[]>(LIKED_IDS);
      qc.setQueryData<string[]>(LIKED_IDS, (old = []) => (liked ? old.filter((x) => x !== id) : [id, ...old.filter((x) => x !== id)]));
      return { prev };
    },
    onError: (_e, _v, ctx) => ctx?.prev && qc.setQueryData(LIKED_IDS, ctx.prev),
    onSettled: () => Promise.all([qc.invalidateQueries({ queryKey: qk.liked }), qc.invalidateQueries({ queryKey: qk.library })]),
  });
}

export function useFollowArtist() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, following }: { id: string; following: boolean }) => send(following ? 'delete' : 'post', `/artists/${id}/follow`),
    onSuccess: (_d, v) => Promise.all([qc.invalidateQueries({ queryKey: qk.artist(v.id) }), qc.invalidateQueries({ queryKey: qk.library })]),
  });
}

export function useAddToPlaylist() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ playlistId, songIds }: { playlistId: string; songIds: string[] }) => send<{ version: number; skippedDuplicates: string[] }>('post', `/playlists/${playlistId}/songs`, { songIds }),
    onSuccess: (_d, v) => Promise.all([qc.invalidateQueries({ queryKey: qk.playlist(v.playlistId) }), qc.invalidateQueries({ queryKey: ['playlists'] })]),
  });
}

/** First page of a plain list endpoint (home shelves etc.). */
export function useList<I>(key: QueryKey, url: string, params: object = {}, staleTime = 60_000) {
  return useQuery({ queryKey: key, staleTime, queryFn: async () => (await get<I[]>(url, params)).data });
}
