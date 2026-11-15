import { create } from 'zustand';
import type { User } from '@/api/types';

interface AuthState {
  accessToken: string | null;
  user: User | null;
  /** false until the first silent refresh attempt finishes, so routes don't flash the login page on reload */
  ready: boolean;
  setSession: (token: string, user: User) => void;
  setUser: (user: User) => void;
  clear: () => void;
  setReady: () => void;
}

/** Access token lives in memory only (never localStorage). The refresh token is an HttpOnly cookie the JS can't read. */
export const useAuth = create<AuthState>((set) => ({
  accessToken: null,
  user: null,
  ready: false,
  setSession: (accessToken, user) => set({ accessToken, user }),
  setUser: (user) => set({ user }),
  clear: () => set({ accessToken: null, user: null }),
  setReady: () => set({ ready: true }),
}));
