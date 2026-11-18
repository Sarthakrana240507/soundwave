import { Schema, model } from 'mongoose';

/** One row per "skip" a limited (free) plan used. Short-lived: the TTL index drops rows after two hours. */
const schema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  at: { type: Date, default: Date.now },
});
schema.index({ userId: 1, at: -1 });
schema.index({ at: 1 }, { expireAfterSeconds: 2 * 3600 });

export const SkipLog = model('SkipLog', schema);
