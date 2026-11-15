import { Schema, model } from 'mongoose';

const schema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: ['new_release', 'artist_update', 'collaboration', 'follower', 'recommendation', 'security', 'system'], required: true },
    title: { type: String, required: true, maxlength: 120 },
    body: { type: String, maxlength: 500 },
    data: { type: Schema.Types.Mixed },
    readAt: Date,
    // Idempotency: the same logical event can never notify a user twice.
    idempotencyKey: { type: String, required: true },
  },
  { timestamps: true },
);
schema.index({ userId: 1, idempotencyKey: 1 }, { unique: true });
schema.index({ userId: 1, readAt: 1, createdAt: -1 });
schema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 90 });

export const Notification = model('Notification', schema);
