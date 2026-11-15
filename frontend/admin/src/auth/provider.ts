import { initializeApp, getApps } from 'firebase/app';
import {
  GoogleAuthProvider, getAuth, onAuthStateChanged, signInWithEmailAndPassword, signInWithPopup, signOut, type User as FbUser,
} from 'firebase/auth';
import { env, firebaseConfigured } from '@/lib/env';

/** Identity provider boundary: the app only ever needs an ID token to hand to our backend. */
export interface AuthProvider {
  /** True when the provider can actually authenticate in this build/environment. */
  available(): boolean;
  signInWithPassword(email: string, password: string): Promise<string>;
  signInWithGoogle(): Promise<string>;
  /** Fresh ID token for the current identity (forces a reload so email_verified is current). */
  currentIdToken(forceRefresh?: boolean): Promise<string | null>;
  signOut(): Promise<void>;
}

export class AuthProviderError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

const FRIENDLY: Record<string, string> = {
  'auth/invalid-credential': 'Incorrect email or password.',
  'auth/wrong-password': 'Incorrect email or password.',
  'auth/user-not-found': 'Incorrect email or password.',
  'auth/too-many-requests': 'Too many attempts. Try again later or reset your password.',
  'auth/popup-closed-by-user': 'Sign-in was cancelled.',
  'auth/network-request-failed': 'Network error. Check your connection.',
  'auth/user-disabled': 'This account has been disabled.',
};

class FirebaseAuthProvider implements AuthProvider {
  private auth() {
    const app = getApps()[0] ?? initializeApp({ apiKey: env.firebase.apiKey, authDomain: env.firebase.authDomain, projectId: env.firebase.projectId, appId: env.firebase.appId });
    return getAuth(app);
  }
  available() {
    return firebaseConfigured();
  }
  private wrap<T>(p: Promise<T>) {
    return p.catch((e: { code?: string; message?: string }) => {
      throw new AuthProviderError(e.code ?? 'auth/unknown', FRIENDLY[e.code ?? ''] ?? 'Authentication failed. Please try again.');
    });
  }
  async signInWithPassword(email: string, password: string) {
    const cred = await this.wrap(signInWithEmailAndPassword(this.auth(), email, password));
    return cred.user.getIdToken(true);
  }
  async signInWithGoogle() {
    const cred = await this.wrap(signInWithPopup(this.auth(), new GoogleAuthProvider()));
    return cred.user.getIdToken(true);
  }
  async currentIdToken(forceRefresh = true) {
    const auth = this.auth();
    // after reload the SDK restores the user asynchronously
    const user: FbUser | null = auth.currentUser ?? (await new Promise<FbUser | null>((res) => { const off = onAuthStateChanged(auth, (u) => { off(); res(u); }); }));
    if (!user) return null;
    if (forceRefresh) await user.reload();
    return user.getIdToken(forceRefresh);
  }
  async signOut() {
    if (firebaseConfigured()) await signOut(this.auth()).catch(() => undefined);
  }
}

let provider: AuthProvider = new FirebaseAuthProvider();
export const authProvider = () => provider;
/** Test/E2E hook. Only ever called from the VITE_E2E build or unit tests. */
export const setAuthProvider = (p: AuthProvider) => {
  provider = p;
};
