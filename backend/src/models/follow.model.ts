import { Schema, model } from 'mongoose';

const schema = new Schema(
  {
    followerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    targetType: { type: String, enum: ['user', 'artist', 'playlist'], required: true },
    targetId: { type: Schema.Types.ObjectId, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
schema.index({ followerId: 1, targetType: 1, targetId: 1 }, { unique: true }); // no duplicate follows
schema.index({ targetType: 1, targetId: 1, createdAt: -1 });
schema.index({ followerId: 1, targetType: 1, createdAt: -1 });

export const Follow = model('Follow', schema);
