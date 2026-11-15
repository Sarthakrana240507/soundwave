import { Schema, model } from 'mongoose';

/** One document per login session; `tokenHash` rotates on every refresh. Only a SHA-256 hash is stored. */
const schema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    familyId: { type: String, required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    previousHashes: [{ type: String }], // reuse of a rotated token => theft => revoke family
    deviceId: String,
    userAgent: { type: String, maxlength: 300 },
    ip: String,
    rememberMe: { type: Boolean, default: false },
    revokedAt: Date,
    lastUsedAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true },
);
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
schema.index({ previousHashes: 1 });

export const RefreshToken = model('RefreshToken', schema, 'refreshTokens');
