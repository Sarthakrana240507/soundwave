import { Schema, model } from 'mongoose';

const schema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    deviceId: { type: String, required: true, maxlength: 128 },
    songId: { type: Schema.Types.ObjectId, ref: 'Song', required: true },
    quality: { type: String, enum: ['low', 'normal', 'high'], default: 'normal' },
    status: { type: String, enum: ['authorized', 'completed', 'revoked'], default: 'authorized' },
    licenseExpiresAt: { type: Date, required: true }, // offline entitlement must be re-validated after this
    sizeBytes: { type: Number, min: 0 },
  },
  { timestamps: true },
);
schema.index({ userId: 1, deviceId: 1, songId: 1 }, { unique: true });
schema.index({ userId: 1, createdAt: -1 });

export const Download = model('Download', schema);
