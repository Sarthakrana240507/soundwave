import { z } from 'zod';

export const password = z
  .string()
  .min(8, 'At least 8 characters')
  .max(128)
  .regex(/[a-z]/, 'Needs a lowercase letter')
  .regex(/[A-Z]/, 'Needs an uppercase letter')
  .regex(/\d/, 'Needs a digit');

const device = {
  deviceId: z.string().min(8).max(128).optional(),
  deviceName: z.string().max(80).optional(),
  platform: z.enum(['android', 'ios', 'web']).default('web'),
  rememberMe: z.boolean().default(false),
  /** 'web' => refresh token delivered as HttpOnly cookie; 'mobile' => in body (store in secure storage). */
  client: z.enum(['web', 'mobile']).default('web'),
};

export const registerBody = z.object({
  email: z.string().email().max(254).transform((s) => s.toLowerCase().trim()),
  password,
  displayName: z.string().trim().min(1).max(60),
});
export const idTokenBody = z.object({ idToken: z.string().min(20), ...device });
export const verifyEmailBody = z.object({ idToken: z.string().min(20) });
export const resendBody = z.object({ email: z.string().email().transform((s) => s.toLowerCase().trim()) });
export const resetPasswordBody = z.object({ oobCode: z.string().min(10).max(512), newPassword: password });
export const refreshBody = z.object({ refreshToken: z.string().min(20).optional() });
export const sessionParams = z.object({ id: z.string().regex(/^[a-f\d]{24}$/i) });

export const updateProfileBody = z
  .object({
    displayName: z.string().trim().min(1).max(60),
    username: z.string().regex(/^[a-z0-9_]{3,30}$/, 'lowercase letters, digits, underscore'),
    bio: z.string().max(300),
    avatarUrl: z.string().url().max(500),
    privacy: z.object({ hideListeningActivity: z.boolean(), privateProfile: z.boolean() }).partial(),
    notificationPrefs: z
      .object({
        push: z.boolean(),
        email: z.boolean(),
        newRelease: z.boolean(),
        follower: z.boolean(),
        collaboration: z.boolean(),
        recommendation: z.boolean(),
      })
      .partial(),
  })
  .partial()
  .strict(); // role/plan/status/emailVerified are NOT accepted from clients
