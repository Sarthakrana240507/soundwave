import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import type { ApiErrorBody, Envelope } from '@/api/types';
import { useAuth } from '@/auth/store';

/** Same-origin in every environment (dev proxy / Vercel rewrite), so the SameSite=Strict refresh cookie is always sent. */
export const http = axios.create({ baseURL: '/api/v1', withCredentials: true, timeout: 15_000 });

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}

export function toApiError(e: unknown): ApiError {
  if (e instanceof ApiError) return e;
  if (axios.isAxiosError(e)) {
    const body = e.response?.data as ApiErrorBody | undefined;
    if (body?.error) return new ApiError(e.response!.status, body.error.code, body.error.message, body.error.details);
    if (e.code === 'ECONNABORTED') return new ApiError(0, 'TIMEOUT', 'The server took too long to respond');
    return new ApiError(e.response?.status ?? 0, 'NETWORK', e.response ? 'Unexpected server response' : 'Cannot reach the server. Check your connection.');
  }
  return new ApiError(0, 'UNKNOWN', e instanceof Error ? e.message : 'Something went wrong');
}

http.interceptors.request.use((cfg) => {
  const t = useAuth.getState().accessToken;
  if (t) cfg.headers.set('Authorization', `Bearer ${t}`);
  return cfg;
});

let refreshing: Promise<string | null> | null = null;
/** Single-flight: concurrent 401s share one refresh, so rotation never trips the reuse detector. */
export function refreshAccessToken(): Promise<string | null> {
  refreshing ??= axios
    .post<Envelope<{ accessToken: string; user: import('@/api/types').User }>>('/api/v1/auth/refresh', {}, { withCredentials: true, headers: { 'X-Requested-With': 'soundwave' }, timeout: 15_000 })
    .then((r) => {
      useAuth.getState().setSession(r.data.data.accessToken, r.data.data.user);
      return r.data.data.accessToken;
    })
    .catch(() => {
      useAuth.getState().clear();
      return null;
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

http.interceptors.response.use(
  (r) => r,
  async (err: AxiosError) => {
    const cfg = err.config as (InternalAxiosRequestConfig & { _retried?: boolean }) | undefined;
    const isAuthCall = cfg?.url?.startsWith('/auth/');
    if (err.response?.status === 401 && cfg && !cfg._retried && !isAuthCall) {
      cfg._retried = true;
      const token = await refreshAccessToken();
      if (token) return http(cfg);
    }
    throw toApiError(err);
  },
);

/** Unwraps the `{success,data,meta}` envelope. */
export async function get<T>(url: string, params?: object) {
  const r = await http.get<Envelope<T>>(url, { params });
  return r.data;
}
export const send = async <T>(method: 'post' | 'patch' | 'put' | 'delete', url: string, body?: unknown, params?: object) =>
  (await http.request<Envelope<T>>({ method, url, data: body, params })).data;
