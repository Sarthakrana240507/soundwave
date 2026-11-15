import { Schema, model } from 'mongoose';

const schema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    deviceId: { type: String, required: true, maxlength: 128 },
    platform: { type: String, enum: ['android', 'ios', 'web'], required: true },
    name: { type: String, maxlength: 80 },
    fcmToken: { type: String, select: false },
    lastSeenAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
);
schema.index({ userId: 1, deviceId: 1 }, { unique: true });

export const Device = model('Device', schema);
