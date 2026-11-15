import { Schema, model, type InferSchemaType } from 'mongoose';

const userSchema = new Schema(
  {
    firebaseUid: { type: String, required: true, unique: true, index: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
    emailVerified: { type: Boolean, default: false },
    displayName: { type: String, required: true, trim: true, minlength: 1, maxlength: 60 },
    username: { type: String, unique: true, sparse: true, lowercase: true, trim: true, match: /^[a-z0-9_]{3,30}$/ },
    avatarUrl: String,
    bio: { type: String, maxlength: 300 },
    role: { type: String, enum: ['user', 'artist', 'admin'], default: 'user', index: true },
    status: { type: String, enum: ['active', 'suspended', 'deleted'], default: 'active', index: true },
    plan: { type: String, enum: ['free', 'premium', 'family', 'student'], default: 'free' },
    artistId: { type: Schema.Types.ObjectId, ref: 'Artist' },
    privacy: {
      hideListeningActivity: { type: Boolean, default: false },
      privateProfile: { type: Boolean, default: false },
    },
    notificationPrefs: {
      push: { type: Boolean, default: true },
      email: { type: Boolean, default: true },
      newRelease: { type: Boolean, default: true },
      follower: { type: Boolean, default: true },
      collaboration: { type: Boolean, default: true },
      recommendation: { type: Boolean, default: true },
    },
    followerCount: { type: Number, default: 0, min: 0 },
    followingCount: { type: Number, default: 0, min: 0 },
    lastLoginAt: Date,
  },
  { timestamps: true },
);
userSchema.index({ displayName: 'text', username: 'text' });

export type UserDoc = InferSchemaType<typeof userSchema>;
export const User = model('User', userSchema);
