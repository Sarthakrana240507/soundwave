export type Plan = 'free' | 'premium' | 'family' | 'student';

export interface Entitlements {
  offlineDownloads: boolean;
  maxDownloadsPerDevice: number;
  maxAudioQuality: 'normal' | 'high';
  skipsPerHour: number | null; // null = unlimited
  showAds: boolean;
  exclusiveContent: boolean;
  listeningRoomsHost: boolean;
}

const PAID: Entitlements = { offlineDownloads: true, maxDownloadsPerDevice: 5000, maxAudioQuality: 'high', skipsPerHour: null, showAds: false, exclusiveContent: true, listeningRoomsHost: true };

/** Single source of truth for what each plan unlocks. Server-side only; clients are told, never trusted. */
export const PLANS: Record<Plan, { label: string; priceMonthlyUsd: number; entitlements: Entitlements }> = {
  free: { label: 'Free', priceMonthlyUsd: 0, entitlements: { offlineDownloads: false, maxDownloadsPerDevice: 0, maxAudioQuality: 'normal', skipsPerHour: 6, showAds: true, exclusiveContent: false, listeningRoomsHost: false } },
  premium: { label: 'Premium', priceMonthlyUsd: 9.99, entitlements: PAID },
  family: { label: 'Family', priceMonthlyUsd: 14.99, entitlements: PAID },
  student: { label: 'Student', priceMonthlyUsd: 4.99, entitlements: PAID },
};

export const entitlementsFor = (plan: string): Entitlements => (PLANS[plan as Plan] ?? PLANS.free).entitlements;
