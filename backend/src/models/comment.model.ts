import { Schema, model } from 'mongoose';

const schema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    targetType: { type: String, enum: ['song', 'album', 'playlist'], required: true },
    targetId: { type: Schema.Types.ObjectId, required: true },
    body: { type: String, required: true, trim: true, maxlength: 1000 },
    status: { type: String, enum: ['visible', 'hidden', 'reported'], default: 'visible' },
    reportCount: { type: Number, default: 0 },
  },
  { timestamps: true },
);
schema.index({ targetType: 1, targetId: 1, createdAt: -1 });
schema.index({ status: 1, reportCount: -1 });

export const Comment = model('Comment', schema);
