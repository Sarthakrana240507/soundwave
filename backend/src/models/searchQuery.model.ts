import { Schema, model } from 'mongoose';

/** Submitted searches: powers "recent searches" (per user) and trending queries (across users). */
const schema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    q: { type: String, required: true, maxlength: 100 }, // normalised (lowercase, collapsed whitespace)
    resultCount: { type: Number, default: 0 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
schema.index({ userId: 1, createdAt: -1 });
schema.index({ createdAt: -1, q: 1 });
schema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 90 });

export const SearchQuery = model('SearchQuery', schema, 'searches');
