import { Schema, model } from 'mongoose';

const schema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    targetType: { type: String, enum: ['song', 'album', 'playlist'], required: true },
    targetId: { type: Schema.Types.ObjectId, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
schema.index({ userId: 1, targetType: 1, targetId: 1 }, { unique: true }); // no duplicate likes
schema.index({ userId: 1, targetType: 1, createdAt: -1 });
schema.index({ targetType: 1, targetId: 1 });

export const Like = model('Like', schema);
