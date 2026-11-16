import { randomUUID } from 'node:crypto';
import { AppError } from '../../src/utils/errors.js';
import type { IdentityProvider, VerifiedIdentity } from '../../src/services/identity.service.js';
import type { Mail, Mailer } from '../../src/services/mailer.service.js';

interface FakeUser {
  uid: string;
  email: string;
  password: string;
  name: string;
  verified: boolean;
  provider: string;
}

export class FakeIdentity implements IdentityProvider {
  users = new Map<string, FakeUser>();
  resetCodes = new Map<string, string>(); // oobCode -> uid

  /** Simulates the client SDK signing in: returns an ID token the backend can verify. */
  signIn(email: string, password: string) {
    const u = [...this.users.values()].find((x) => x.email === email && x.password === password);
    if (!u) throw new Error('fake: bad credentials');
    return `fake:${u.uid}`;
  }
  googleSignIn(email: string, name: string) {
    let u = [...this.users.values()].find((x) => x.email === email);
    if (!u) {
      u = { uid: randomUUID(), email, password: '', name, verified: true, provider: 'google.com' };
      this.users.set(u.uid, u);
    }
    return `fake:${u.uid}`;
  }
  markVerified(email: string) {
    [...this.users.values()].find((x) => x.email === email)!.verified = true;
  }

  async verifyIdToken(idToken: string): Promise<VerifiedIdentity> {
    const u = this.users.get(idToken.replace('fake:', ''));
    if (!idToken.startsWith('fake:') || !u) throw new AppError(401, 'INVALID_ID_TOKEN', 'Invalid or expired identity token');
    return { uid: u.uid, email: u.email, emailVerified: u.verified, name: u.name, provider: u.provider };
  }
  async createUser(i: { email: string; password: string; displayName: string }) {
    if ([...this.users.values()].some((u) => u.email === i.email)) throw new AppError(409, 'EMAIL_IN_USE', 'exists');
    const uid = randomUUID();
    this.users.set(uid, { uid, email: i.email, password: i.password, name: i.displayName, verified: false, provider: 'password' });
    return { uid };
  }
  async deleteUser(uid: string) {
    this.users.delete(uid);
  }
  async revokeUserSessions() {}
  async generateVerificationLink(email: string) {
    return `https://fake.test/verify?email=${email}`;
  }
  async generatePasswordResetLink(email: string) {
    const u = [...this.users.values()].find((x) => x.email === email);
    if (!u) return null;
    const code = `code-${randomUUID()}`;
    this.resetCodes.set(code, u.uid);
    return `https://fake.test/reset?oobCode=${code}`;
  }
  async confirmPasswordReset(oobCode: string, newPassword: string) {
    const uid = this.resetCodes.get(oobCode);
    if (!uid) throw new AppError(400, 'BAD_REQUEST', 'Reset code is invalid or expired');
    const user = this.users.get(uid)!;
    user.password = newPassword;
    this.resetCodes.delete(oobCode);
    return { email: user.email };
  }
}

export class OutboxMailer implements Mailer {
  sent: Mail[] = [];
  async send(m: Mail) {
    this.sent.push(m);
    return true;
  }
}
