import { toApiError, http } from '@/lib/api';
import type { Envelope, User } from '@/api/types';
import { authProvider } from './provider';
import { useAuth } from './store';

type LoginResult = { accessToken: string; user: User };
const device = () => {
  let id: string;
  try {
    id = localStorage.getItem('sw.deviceId') ?? '';
    if (!id) localStorage.setItem('sw.deviceId', (id = `web-${crypto.randomUUID()}`));
  } catch {
    id = `web-${Math.random().toString(36).slice(2)}-session`;
  }
  return { deviceId: id, deviceName: navigator.userAgent.slice(0, 70), platform: 'web' as const };
};

/** Exchange a provider ID token for our own session. The backend re-verifies everything; nothing here is trusted. */
async function exchange(path: '/auth/login' | '/auth/google', idToken: string, rememberMe: boolean) {
  try {
    const r = await http.post<Envelope<LoginResult>>(path, { idToken, rememberMe, client: 'web', ...device() });
    useAuth.getState().setSession(r.data.data.accessToken, r.data.data.user);
    return r.data.data.user;
  } catch (e) {
    throw toApiError(e);
  }
}

export const session = {
  async login(email: string, password: string, rememberMe: boolean) {
    return exchange('/auth/login', await authProvider().signInWithPassword(email, password), rememberMe);
  },
  async google(rememberMe = true) {
    return exchange('/auth/google', await authProvider().signInWithGoogle(), rememberMe);
  },
  async register(input: { email: string; password: string; displayName: string }) {
    try {
      return (await http.post<Envelope<{ user: User; verificationEmailSent: boolean; demoInboxUrl?: string }>>('/auth/register', input)).data.data;
    } catch (e) {
      throw toApiError(e);
    }
  },
  /** After the user clicks the emailed link: pull a fresh token and let the backend confirm verification. */
  async confirmVerification() {
    const idToken = await authProvider().currentIdToken(true);
    if (!idToken) return null;
    try {
      return (await http.post<Envelope<User>>('/auth/verify-email', { idToken })).data.data;
    } catch (e) {
      throw toApiError(e);
    }
  },
  async logout() {
    try {
      await http.post('/auth/logout', {}, { headers: { 'X-Requested-With': 'soundwave' } });
    } catch {
      /* the session is cleared locally either way */
    }
    await authProvider().signOut();
    useAuth.getState().clear();
  },
};
