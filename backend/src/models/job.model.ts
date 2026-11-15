import { Schema, model } from 'mongoose';

/** Durable background job (email, push, fan-out). Claimed atomically, retried with backoff, safe across instances. */
const schema = new Schema(
  {
    type: { type: String, enum: ['push', 'email', 'release_fanout'], required: true },
    payload: { type: Schema.Types.Mixed, required: true },
    status: { type: String, enum: ['pending', 'processing', 'done', 'skipped', 'failed'], default: 'pending' },
    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 5 },
    runAt: { type: Date, default: Date.now },
    lockedAt: Date,
    finishedAt: Date,
    lastError: { type: String, maxlength: 500 },
    dedupeKey: { type: String },
  },
  { timestamps: true },
);
schema.index({ status: 1, runAt: 1 });
schema.index({ dedupeKey: 1 }, { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' } } });
schema.index({ finishedAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 7 }); // housekeeping

export const Job = model('Job', schema, 'jobs');
