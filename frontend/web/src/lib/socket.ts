import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { io, type Socket } from 'socket.io-client';
import { qk } from '@/api/hooks';
import { refreshAccessToken } from '@/lib/api';
import { useAuth } from '@/auth/store';
import { toast } from '@/components/ui';
import { env } from './env';

let socket: Socket | null = null;

/** One shared connection. The token is read fresh on every (re)connect, and an expired token triggers a silent refresh. */
export function getSocket(): Socket {
  if (socket) return socket;
  // In dev/E2E the API is same-origin through the proxy; in production VITE_API_URL points at the API (websockets can't go through a static-host rewrite).
  const url = import.meta.env.DEV || env.e2e ? window.location.origin : env.apiUrl;
  socket = io(url, { auth: (cb) => cb({ token: useAuth.getState().accessToken }), transports: ['websocket'], reconnectionDelayMax: 8000 });
  socket.on('connect_error', async (err) => {
    if (err.message === 'UNAUTHORIZED') {
      const t = await refreshAccessToken();
      if (t) socket?.connect();
    }
  });
  return socket;
}
export function closeSocket() {
  socket?.disconnect();
  socket = null;
}

/** Ack-style emit as a promise. */
export function emitAck<T = unknown>(event: string, payload?: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    getSocket().timeout(8000).emit(event, payload, (err: Error | null, res: { ok: boolean; data?: T; error?: { code: string; message: string } }) => {
      if (err) return reject(new Error('The server did not respond in time'));
      if (!res.ok) return reject(Object.assign(new Error(res.error?.message ?? 'Request failed'), { code: res.error?.code }));
      resolve(res.data as T);
    });
  });
}

/** Live notifications: bump the unread badge and show a toast as they arrive. */
export function useLiveNotifications() {
  const qc = useQueryClient();
  const authed = useAuth((s) => !!s.user);
  useEffect(() => {
    if (!authed) return;
    const s = getSocket();
    const on = (n: { title: string }) => {
      void qc.invalidateQueries({ queryKey: qk.unread });
      void qc.invalidateQueries({ queryKey: qk.notifications });
      toast.info(n.title);
    };
    s.on('notification:new', on);
    return () => { s.off('notification:new', on); };
  }, [authed, qc]);
}
