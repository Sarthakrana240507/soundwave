import { RefreshToken } from '../models/index.js';

export const sessionRepository = {
  listActiveForUser: (userId: string) =>
    RefreshToken.find({ userId, revokedAt: null, expiresAt: { $gt: new Date() } }).sort({ lastUsedAt: -1 }),
  revokeOne: (id: string, userId: string) =>
    RefreshToken.findOneAndUpdate({ _id: id, userId, revokedAt: null }, { $set: { revokedAt: new Date() } }),
  revokeAllForUser: (userId: string) =>
    RefreshToken.updateMany({ userId, revokedAt: null }, { $set: { revokedAt: new Date() } }),
  revokeFamily: (familyId: string) =>
    RefreshToken.updateMany({ familyId, revokedAt: null }, { $set: { revokedAt: new Date() } }),
};
