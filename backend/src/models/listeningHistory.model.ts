import { Schema, model } from 'mongoose';

const schema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    songId: { type: Schema.Types.ObjectId, ref: 'Song', required: true },
    artistId: { type: Schema.Types.ObjectId, ref: 'Artist', required: true },
    genreIds: [{ type: Schema.Types.ObjectId, ref: 'Genre' }],
    playedAt: { type: Date, default: Date.now },
    listenedSec: { type: Number, required: true, min: 0 },
    completed: { type: Boolean, default: false },
    skipped: { type: Boolean, default: false },
    source: { type: String, enum: ['home', 'search', 'playlist', 'album', 'artist', 'room', 'radio', 'recommendation'], default: 'home' },
    positionSec: { type: Number, min: 0, default: 0 },
    clientEventId: { type: String, maxlength: 64 }, // idempotency for offline sync / retries
    counted: { type: Boolean, default: false }, // whether this event incremented playCount
  },
  { timestamps: false },
);
schema.index({ userId: 1, playedAt: -1 });
schema.index({ userId: 1, songId: 1 });
schema.index({ songId: 1, playedAt: -1 });
schema.index({ playedAt: -1 });
schema.index({ userId: 1, clientEventId: 1 }, { unique: true, partialFilterExpression: { clientEventId: { $type: 'string' } } });

export const ListeningHistory = model('ListeningHistory', schema, 'listeningHistory');
