import { readFileSync } from 'node:fs';
import { cert, getApps, initializeApp, type ServiceAccount } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { env } from '../config/env.js';
import { AppError, badRequest } from '../utils/errors.js';

export interface VerifiedIdentity {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  picture?: string;
  provider: string;
}

/** Boundary around the external identity provider (Firebase). Swappable in tests. */
export interface IdentityProvider {
  verifyIdToken(idToken: string): Promise<VerifiedIdentity>;
  createUser(input: { email: string; password: string; displayName: string }): Promise<{ uid: string }>;
  deleteUser(uid: string): Promise<void>;
  revokeUserSessions(uid: string): Promise<void>;
  generateVerificationLink(email: string): Promise<string>;
  generatePasswordResetLink(email: string): Promise<string | null>;
  /** Resolves with the account's email so the caller can end that user's sessions. */
  confirmPasswordReset(oobCode: string, newPassword: string): Promise<{ email: string | null }>;
}

class FirebaseIdentityProvider implements IdentityProvider {
  private auth() {
    if (!getApps().length) {
      let credential: ServiceAccount | undefined;
      if (env.FIREBASE_SERVICE_ACCOUNT_BASE64) {
        credential = JSON.parse(Buffer.from(env.FIREBASE_SERVICE_ACCOUNT_BASE64, 'base64').toString('utf8'));
      } else if (env.GOOGLE_APPLICATION_CREDENTIALS) {
        credential = JSON.parse(readFileSync(env.GOOGLE_APPLICATION_CREDENTIALS, 'utf8'));
      }
      if (!credential) {
        throw new AppError(503, 'IDENTITY_NOT_CONFIGURED', 'Firebase is not configured on this server');
      }
      initializeApp({ credential: cert(credential) });
    }
    return getAuth();
  }

  async verifyIdToken(idToken: string): Promise<VerifiedIdentity> {
    try {
      const d = await this.auth().verifyIdToken(idToken, true);
      if (!d.email) throw badRequest('Account has no email address');
      return {
        uid: d.uid,
        email: d.email,
        emailVerified: d.email_verified === true,
        name: d.name,
        picture: d.picture,
        provider: d.firebase.sign_in_provider,
      };
    } catch (e) {
      if (e instanceof AppError) throw e;
      throw new AppError(401, 'INVALID_ID_TOKEN', 'Invalid or expired identity token');
    }
  }

  async createUser(input: { email: string; password: string; displayName: string }) {
    try {
      const u = await this.auth().createUser({ ...input, emailVerified: false });
      return { uid: u.uid };
    } catch (e) {
      if ((e as { code?: string }).code === 'auth/email-already-exists') {
        throw new AppError(409, 'EMAIL_IN_USE', 'An account with this email already exists');
      }
      throw e;
    }
  }

  async deleteUser(uid: string) {
    await this.auth().deleteUser(uid);
  }

  async revokeUserSessions(uid: string) {
    await this.auth().revokeRefreshTokens(uid);
  }

  async generateVerificationLink(email: string) {
    return this.auth().generateEmailVerificationLink(email, { url: `${env.APP_WEB_URL}/verify-email` });
  }

  async generatePasswordResetLink(email: string) {
    try {
      return await this.auth().generatePasswordResetLink(email, { url: `${env.APP_WEB_URL}/login` });
    } catch (e) {
      if ((e as { code?: string }).code === 'auth/user-not-found') return null;
      throw e;
    }
  }

  async confirmPasswordReset(oobCode: string, newPassword: string) {
    if (!env.FIREBASE_WEB_API_KEY) {
      throw new AppError(503, 'IDENTITY_NOT_CONFIGURED', 'FIREBASE_WEB_API_KEY is not configured');
    }
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:resetPassword?key=${encodeURIComponent(env.FIREBASE_WEB_API_KEY)}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ oobCode, newPassword }),
        signal: AbortSignal.timeout(8_000),
      },
    );
    if (!res.ok) throw badRequest('Reset code is invalid or expired');
    const body = (await res.json().catch(() => ({}))) as { email?: unknown };
    return { email: typeof body.email === 'string' ? body.email.toLowerCase() : null };
  }
}

let provider: IdentityProvider = new FirebaseIdentityProvider();
export const identity = () => provider;
export const setIdentityProvider = (p: IdentityProvider) => {
  provider = p;
};
