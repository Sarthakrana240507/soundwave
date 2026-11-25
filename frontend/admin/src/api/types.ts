export interface Envelope<T> { success: true; data: T; meta?: { nextCursor: string | null; limit: number } }
export interface ApiErrorBody { success: false; error: { code: string; message: string; details?: unknown }; requestId?: string }

export interface User { id: string; email: string; emailVerified: boolean; displayName: string; username: string | null; avatarUrl: string | null; bio: string | null; role: 'user' | 'artist' | 'admin'; plan: 'free' | 'premium' | 'family' | 'student'; privacy: { hideListeningActivity: boolean; privateProfile: boolean }; notificationPrefs: NotificationPrefs }
export interface NotificationPrefs { push: boolean; email: boolean; newRelease: boolean; follower: boolean; collaboration: boolean; recommendation: boolean }
export interface ArtistBrief { id: string; name: string; slug?: string; imageUrl: string | null; verified: boolean }
export interface Song { id: string; title: string; artist: ArtistBrief | null; album: { id: string; title: string; coverUrl: string | null } | null; trackNumber: number | null; genreIds: string[]; durationSec: number; coverUrl: string | null; explicit: boolean; premiumOnly: boolean; license: string; playCount: number; likeCount: number; status: string; releasedAt: string; mimeType?: string; lyrics?: { timeMs: number; text: string }[]; likedAt?: string; addedAt?: string }
export interface Album { id: string; title: string; artist: ArtistBrief | null; coverUrl: string | null; releaseDate: string; type: string; trackCount: number; durationSec: number; saveCount: number; tracks?: Song[] }
export interface Artist { id: string; name: string; slug: string; bio: string | null; imageUrl: string | null; verified: boolean; followerCount: number; monthlyListeners: number; isFollowing?: boolean; popularSongs?: Song[]; albums?: Album[] }
export interface Genre { id: string; name: string; slug: string; color: string | null }
export interface PlaylistBrief { id: string; name: string; description: string | null; coverUrl: string | null; ownerId: string; owner?: { id: string; displayName: string; username: string | null }; visibility: 'public' | 'private'; collaborative: boolean; trackCount: number; followerCount: number; version: number; role: 'owner' | 'editor' | 'viewer' | 'public' | 'none'; updatedAt: string }
export interface Playlist extends PlaylistBrief { isFollowing: boolean; collaborators: { userId: string; permission: 'view' | 'edit' }[]; tracks: Song[] }
export interface RecItem { song: Song; score: number; reasons: string[]; liked: boolean }
export interface PublicUser { id: string; displayName: string; username: string | null; avatarUrl: string | null }
export interface Profile extends PublicUser { isSelf: boolean; isFollowing: boolean; locked: boolean; bio?: string | null; followerCount?: number; followingCount?: number }
export interface ActivityItem { id: string; type: string; at: string; user: PublicUser; target: { type: string; id: string; title: string; subtitle: string | null } }
export interface AppNotification { id: string; type: string; title: string; body: string | null; data: Record<string, string> | null; read: boolean; createdAt: string }
export interface Session { id: string; current: boolean; deviceId: string | null; userAgent: string | null; ip: string | null; lastUsedAt: string; expiresAt: string }
export interface PlanInfo { id: string; label: string; priceMonthlyUsd: number; priceMonthly?: number; currency?: 'INR' | 'USD'; entitlements: { offlineDownloads: boolean; maxAudioQuality: string; skipsPerHour: number | null; showAds: boolean; exclusiveContent: boolean; listeningRoomsHost: boolean } }
export interface RoomSnapshot { member: boolean; code: string; name: string; status: string; host: { id: string; displayName: string }; playback: { song: { id: string; title: string; artist: string | null; durationSec: number } | null; isPlaying: boolean; positionMs: number; updatedAtServer: string; revision: number }; queue: { index: number; song: { id: string; title: string; artist: string | null } | null; addedBy: string }[]; participants: { userId: string; displayName: string; avatarUrl: string | null; role: string; online: boolean }[]; serverTime: number }

/* ---------- admin / studio ---------- */
export type ModStatus = 'pending' | 'approved' | 'removed';
export interface AdminSong extends Song { status: ModStatus }
export interface AdminArtist { id: string; name: string; slug: string; bio: string | null; imageUrl: string | null; verified: boolean; followerCount: number; monthlyListeners: number; status: ModStatus; ownerUserId: string | null; createdAt: string }
export interface AdminAlbum extends Album { status: ModStatus }
export interface AdminUser { id: string; email: string; displayName: string; username: string | null; role: 'user' | 'artist' | 'admin'; status: 'active' | 'suspended' | 'deleted'; plan: string; emailVerified: boolean; createdAt: string; lastLoginAt: string | null }
export interface Report { id: string; targetType: string; targetId: string; reason: string; details: string | null; status: 'open' | 'resolved' | 'dismissed'; reporter: { id: string; displayName: string } | null; createdAt: string; resolution: string | null }
export interface AuditEntry { id: string; action: string; actor: { id: string; displayName: string } | null; targetType: string | null; targetId: string | null; before: unknown; after: unknown; ip: string | null; requestId: string | null; at: string }
export interface SubscriptionRow { id: string; user: { id: string; email: string } | null; plan: string; status: string; provider: string; currentPeriodEnd: string | null }
export interface Analytics {
  windowDays: number;
  totals: { usersByStatus: Record<string, number>; songsByStatus: Record<string, number>; activeUsersByPlan: Record<string, number> };
  activeListeners24h: number;
  moderation: { openReports: number; pendingSongs: number };
  system: { failedJobs: number };
  playsPerDay: { date: string; plays: number; listeners: number }[];
  signupsPerDay: { date: string; signups: number }[];
  topSongs: { id: string; title: string; plays: number }[];
  topArtists: { id: string; name: string; plays: number }[];
}
export interface ArtistAnalytics { windowDays: number; artist: { id: string; name: string; followerCount: number; monthlyListeners: number }; totalPlays: number; uniqueListeners: number; playsPerDay: { date: string; plays: number }[]; topSongs: { id: string; title: string; plays: number; listeners: number }[] }
