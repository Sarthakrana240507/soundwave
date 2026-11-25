import { AuditLog, Device } from '../models/index.js';
import { userRepository } from '../repositories/user.repository.js';
import { sessionRepository } from '../repositories/session.repository.js';
import { signAccessToken } from '../middlewares/auth.js';
import { env } from '../config/env.js';
import { AppError, forbidden, notFound, unauthorized } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { identity, type VerifiedIdentity } from './identity.service.js';
import { getMailer, templates } from './mailer.service.js';
import { tokenService, type SessionMeta } from './token.service.js';
import { notify } from './notification.service.js';

type UserDocument = NonNullable<Awaited<ReturnType<typeof userRepository.findById>>>;

export const toPublicUser = (u: UserDocument) => ({
  id: String(u._id),
  email: u.email,
  emailVerified: u.emailVerified,
  displayName: u.displayName,
  username: u.username ?? null,
  avatarUrl: u.avatarUrl ?? null,
  bio: u.bio ?? null,
  role: u.role,
  plan: u.plan,
  privacy: u.privacy,
  notificationPrefs: u.notificationPrefs,
});

export interface DeviceInput {
  deviceId?: string;
  deviceName?: string;
  platform: 'android' | 'ios' | 'web';
}

async function issueSession(user: UserDocument, meta: SessionMeta, device: DeviceInput) {
  const { session, refreshToken } = await tokenService.createSession(String(user._id), meta);
  if (device.deviceId) {
    const known = await Device.countDocuments({ userId: user._id });
    const seen = known > 0 && (await Device.exists({ userId: user._id, deviceId: device.deviceId }));
    if (known > 0 && !seen) {
      await notify({ userId: String(user._id), type: 'security', title: 'New device signed in', body: `${device.deviceName ?? device.platform} signed in to your account`, idempotencyKey: `newdevice:${user._id}:${device.deviceId}` });
    }
    await Device.updateOne(
      { userId: user._id, deviceId: device.deviceId },
      { $set: { platform: device.platform, name: device.deviceName, lastSeenAt: new Date() } },
      { upsert: true },
    );
  }
  return buildAuthResult(user, String(session._id), refreshToken, session.rememberMe);
}

function buildAuthResult(user: UserDocument, sessionId: string, refreshToken: string, rememberMe: boolean) {
  return {
    accessToken: signAccessToken({ id: String(user._id), role: user.role, sessionId }),
    expiresIn: env.ACCESS_TOKEN_TTL,
    user: toPublicUser(user),
    refreshToken,
    rememberMe,
  };
}

/** Find the Mongo profile for a verified identity, creating it on first sight. Identity fields come from the token only. */
async function syncUser(id: VerifiedIdentity): Promise<UserDocument> {
  let user = await userRepository.findByFirebaseUid(id.uid);
  if (!user) {
    const sameEmail = await userRepository.findByEmail(id.email);
    if (sameEmail && sameEmail.firebaseUid !== id.uid) {
      throw new AppError(409, 'EMAIL_IN_USE', 'This email is already linked to a different account');
    }
    user = await userRepository.create({
      firebaseUid: id.uid,
      email: id.email,
      emailVerified: id.emailVerified,
      displayName: id.name?.trim().slice(0, 60) || id.email.split('@')[0]!,
      avatarUrl: id.picture,
    });
  } else if (user.emailVerified !== id.emailVerified || user.email !== id.email.toLowerCase()) {
    user.emailVerified = id.emailVerified;
    user.email = id.email.toLowerCase();
    await user.save();
  }
  return user;
}

function assertCanSignIn(user: UserDocument) {
  if (user.status === 'suspended') throw forbidden('This account has been suspended');
  if (user.status === 'deleted') throw unauthorized('Account not found');
}

export const authService = {
  async register(input: { email: string; password: string; displayName: string }) {
    if (await userRepository.findByEmail(input.email)) {
      throw new AppError(409, 'EMAIL_IN_USE', 'An account with this email already exists');
    }
    const { uid } = await identity().createUser(input);
    let user: UserDocument;
    try {
      user = await userRepository.create({ firebaseUid: uid, email: input.email, emailVerified: false, displayName: input.displayName });
    } catch (err) {
      await identity().deleteUser(uid).catch((e) => logger.error({ e, uid }, 'Compensation delete failed'));
      throw err;
    }
    const verificationEmailSent = await authService.sendVerification(user.email, user.displayName);
    // MAIL_DEMO only: where the apps can send the person to read the (not really sent) email. Absent in every real deployment.
    const demoInboxUrl = env.MAIL_DEMO === 'true' ? `${env.API_BASE_URL.replace(/\/$/, '')}/__demo/mail` : undefined;
    return { user: toPublicUser(user), verificationEmailSent, ...(demoInboxUrl ? { demoInboxUrl } : {}) };
  },

  async sendVerification(email: string, displayName: string) {
    const link = await identity().generateVerificationLink(email);
    return getMailer().send(templates.verification(email, displayName, link));
  },

  /** Always resolves; never reveals whether the email exists. */
  async resendVerification(email: string) {
    const user = await userRepository.findByEmail(email);
    if (user && !user.emailVerified && user.status === 'active') {
      await authService.sendVerification(user.email, user.displayName).catch((e) => logger.error({ e }, 'resend failed'));
    }
  },

  async verifyEmail(idToken: string) {
    const id = await identity().verifyIdToken(idToken);
    if (!id.emailVerified) throw new AppError(400, 'EMAIL_NOT_VERIFIED', 'Email has not been verified yet');
    const user = await syncUser(id);
    if (!user.emailVerified) {
      user.emailVerified = true;
      await user.save();
    }
    await getMailer().send(templates.welcome(user.email, user.displayName));
    return toPublicUser(user);
  },

  /** Login and Google sign-in share one path: the client authenticates with Firebase, we verify the token. */
  async signIn(idToken: string, meta: SessionMeta, device: DeviceInput) {
    const id = await identity().verifyIdToken(idToken);
    if (!id.emailVerified) {
      throw new AppError(403, 'EMAIL_NOT_VERIFIED', 'Please verify your email before signing in');
    }
    const user = await syncUser(id);
    assertCanSignIn(user);
    user.lastLoginAt = new Date();
    await user.save();
    return issueSession(user, meta, device);
  },

  async refresh(rawRefreshToken: string) {
    const { session, refreshToken } = await tokenService.rotate(rawRefreshToken);
    const user = await userRepository.findById(String(session.userId));
    if (!user || user.status !== 'active') {
      await sessionRepository.revokeFamily(session.familyId);
      throw unauthorized('Account is not available');
    }
    return buildAuthResult(user, String(session._id), refreshToken, session.rememberMe);
  },

  async logout(opts: { sessionId?: string; userId?: string; rawRefreshToken?: string }) {
    if (opts.rawRefreshToken) await tokenService.revokeByRaw(opts.rawRefreshToken);
    if (opts.sessionId && opts.userId) await sessionRepository.revokeOne(opts.sessionId, opts.userId);
  },

  async listSessions(userId: string, currentSessionId: string) {
    const rows = await sessionRepository.listActiveForUser(userId);
    return rows.map((s) => ({
      id: String(s._id),
      current: String(s._id) === currentSessionId,
      deviceId: s.deviceId ?? null,
      userAgent: s.userAgent ?? null,
      ip: s.ip ?? null,
      lastUsedAt: s.lastUsedAt,
      createdAt: (s as unknown as { createdAt: Date }).createdAt,
      expiresAt: s.expiresAt,
    }));
  },

  async revokeSession(userId: string, sessionId: string) {
    const revoked = await sessionRepository.revokeOne(sessionId, userId);
    if (!revoked) throw notFound('Session');
  },

  async forgotPassword(email: string) {
    const user = await userRepository.findByEmail(email);
    if (!user || user.status !== 'active') return;
    const link = await identity().generatePasswordResetLink(user.email);
    if (link) await getMailer().send(templates.passwordReset(user.email, link));
  },

  async resetPassword(oobCode: string, newPassword: string) {
    const { email } = await identity().confirmPasswordReset(oobCode, newPassword);
    // A reset is what people do when an account may be compromised: end every session so a stolen refresh token stops working.
    // The identity provider tells us whose password changed, so nothing here is trusted from the client.
    const user = email ? await userRepository.findByEmail(email) : null;
    if (user) {
      await sessionRepository.revokeAllForUser(String(user._id));
      await AuditLog.create({ actorId: user._id, action: 'auth.password_reset', targetType: 'user', targetId: user._id }).catch(() => undefined);
    }
  },

  async updateProfile(userId: string, patch: Record<string, unknown>) {
    const flat: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(patch)) {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        for (const [k2, v2] of Object.entries(v)) flat[`${k}.${k2}`] = v2;
      } else flat[k] = v;
    }
    const user = await userRepository.updateById(userId, flat).catch((e) => {
      if (e?.code === 11000) throw new AppError(409, 'USERNAME_TAKEN', 'That username is already taken');
      throw e;
    });
    if (!user) throw notFound('User');
    return toPublicUser(user);
  },

  async getProfile(userId: string) {
    const user = await userRepository.findById(userId);
    if (!user || user.status === 'deleted') throw notFound('User');
    return toPublicUser(user);
  },

  async deleteAccount(userId: string) {
    const user = await userRepository.findById(userId);
    if (!user) throw notFound('User');
    await identity().deleteUser(user.firebaseUid);
    await sessionRepository.revokeAllForUser(userId);
    // Soft-delete + anonymise: keeps referential integrity for playlists/history while removing PII.
    user.status = 'deleted';
    user.email = `deleted+${user._id}@deleted.invalid`;
    user.displayName = 'Deleted user';
    user.username = undefined;
    user.avatarUrl = undefined;
    user.bio = undefined;
    user.firebaseUid = `deleted:${user._id}`;
    await user.save();
  },
};
