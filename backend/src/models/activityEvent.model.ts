import { Schema, model } from 'mongoose';

const schema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: ['played', 'liked', 'followed', 'created_playlist', 'shared', 'joined_room', 'recommendation_impression', 'recommendation_feedback'], required: true },
    targetType: { type: String, enum: ['song', 'album', 'artist', 'playlist', 'user', 'room'] },
    targetId: { type: Schema.Types.ObjectId },
    meta: { type: Schema.Types.Mixed },
    visibility: { type: String, enum: ['public', 'private'], default: 'public' },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
schema.index({ userId: 1, createdAt: -1 });
schema.index({ type: 1, createdAt: -1 });
schema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 180 });

export const ActivityEvent = model('ActivityEvent', schema, 'activityEvents');
