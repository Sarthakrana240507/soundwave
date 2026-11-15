import { Schema, model } from 'mongoose';

const schema = new Schema(
  {
    actorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    action: { type: String, required: true, maxlength: 80 }, // e.g. "song.delete", "user.suspend"
    targetType: String,
    targetId: Schema.Types.ObjectId,
    before: Schema.Types.Mixed,
    after: Schema.Types.Mixed,
    ip: String,
    requestId: String,
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
schema.index({ actorId: 1, createdAt: -1 });
schema.index({ action: 1, createdAt: -1 });
schema.index({ targetType: 1, targetId: 1 });

export const AuditLog = model('AuditLog', schema, 'auditLogs');
