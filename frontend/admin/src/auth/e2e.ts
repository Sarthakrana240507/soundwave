/**
 * E2E-only identity provider. It talks to the test harness backend (`/__e2e/*`), which swaps the real Firebase
 * verifier for an in-memory one. Imported dynamically only when VITE_E2E=true, so normal builds never include it.
 */
import { AuthProviderError, setAuthProvider } from './provider';

let current: string | null = null;
async function call(path: string, body: unknown) {
  const r = await fetch(`/__e2e/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new AuthProviderError('auth/invalid-credential', 'Incorrect email or password.');
  return j as { idToken: string };
}
export function installE2EAuth() {
  setAuthProvider({
    available: () => true,
    signInWithPassword: async (email, password) => (current = (await call('signin', { email, password })).idToken),
    signInWithGoogle: async () => (current = (await call('google', { email: 'google.user@example.com', name: 'Google User' })).idToken),
    currentIdToken: async () => current,
    signOut: async () => { current = null; },
  });
}
