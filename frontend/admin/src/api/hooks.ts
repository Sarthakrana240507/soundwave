import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { get, send } from '@/lib/api';
import type * as T from './types';

export function useCursorList<I>(key: QueryKey, url: string, params: object = {}, enabled = true) {
  const q = useInfiniteQuery({
    queryKey: key, enabled, initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) => get<I[]>(url, { ...params, ...(pageParam ? { cursor: pageParam } : {}) }),
    getNextPageParam: (last) => last.meta?.nextCursor ?? undefined,
  });
  return { ...q, items: q.data?.pages.flatMap((p) => p.data) ?? [] };
}

export const useAnalytics = (days: number) => useQuery({ queryKey: ['analytics', days], queryFn: async () => (await get<T.Analytics>('/admin/analytics', { days })).data, refetchInterval: 60_000 });
export const useArtistAnalytics = (days: number) => useQuery({ queryKey: ['artist-analytics', days], queryFn: async () => (await get<T.ArtistAnalytics>('/artist-dashboard/analytics', { days })).data });
export const useGenres = () => useQuery({ queryKey: ['genres'], queryFn: async () => (await get<T.Genre[]>('/genres')).data, staleTime: 60_000 });
export const useArtistProfile = () => useQuery({ queryKey: ['artist-profile'], queryFn: async () => (await get<T.AdminArtist>('/artist-dashboard/profile')).data });

/** Generic mutation that invalidates the given query-key prefixes on success. */
export function useAction<V, R = unknown>(fn: (v: V) => Promise<R>, invalidate: QueryKey[] = []) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => Promise.all(invalidate.map((k) => qc.invalidateQueries({ queryKey: k }))) });
}
export { get, send };
