import { Schema, model } from 'mongoose';

const artistSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    slug: { type: String, required: true, unique: true, lowercase: true },
    bio: { type: String, maxlength: 4000 },
    imageUrl: String,
    verified: { type: Boolean, default: false },
    genres: [{ type: Schema.Types.ObjectId, ref: 'Genre' }],
    ownerUserId: { type: Schema.Types.ObjectId, ref: 'User', index: true },
    followerCount: { type: Number, default: 0, min: 0 },
    monthlyListeners: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: ['pending', 'approved', 'removed'], default: 'approved', index: true },
  },
  { timestamps: true },
);
artistSchema.index({ name: 'text' });
artistSchema.index({ status: 1, followerCount: -1, _id: -1 });

export const Artist = model('Artist', artistSchema);
