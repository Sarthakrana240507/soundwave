import { Schema, model } from 'mongoose';

const schema = new Schema(
  {
    reporterId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    targetType: { type: String, enum: ['song', 'playlist', 'user', 'comment'], required: true },
    targetId: { type: Schema.Types.ObjectId, required: true },
    reason: { type: String, enum: ['spam', 'inappropriate', 'copyright', 'harassment', 'other'], required: true },
    details: { type: String, maxlength: 1000 },
    status: { type: String, enum: ['open', 'resolved', 'dismissed'], default: 'open' },
    resolvedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    resolution: { type: String, maxlength: 500 },
    resolvedAt: Date,
  },
  { timestamps: true },
);
schema.index({ reporterId: 1, targetType: 1, targetId: 1 }, { unique: true }); // one report per user per target
schema.index({ status: 1, createdAt: -1 });
schema.index({ targetType: 1, targetId: 1 });

export const Report = model('Report', schema);
