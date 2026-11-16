import { Schema, model } from 'mongoose';

const songSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    artistId: { type: Schema.Types.ObjectId, ref: 'Artist', required: true, index: true },
    featuredArtistIds: [{ type: Schema.Types.ObjectId, ref: 'Artist' }],
    albumId: { type: Schema.Types.ObjectId, ref: 'Album', index: true },
    trackNumber: { type: Number, min: 1 },
    genreIds: [{ type: Schema.Types.ObjectId, ref: 'Genre' }],
    durationSec: { type: Number, required: true, min: 1, max: 60 * 60 * 4 },
    // Storage reference only. Never serialised to clients; playback goes through signed /stream URLs.
    audio: {
      storage: { type: String, enum: ['cloudinary', 's3', 'local'], required: true },
      key: { type: String, required: true, select: false },
      mimeType: { type: String, required: true, enum: ['audio/mpeg', 'audio/mp4', 'audio/ogg', 'audio/flac', 'audio/wav'] },
      sizeBytes: { type: Number, required: true, min: 1, select: false },
    },
    coverUrl: String,
    lyrics: [{ timeMs: { type: Number, min: 0 }, text: String, _id: false }],
    explicit: { type: Boolean, default: false },
    license: { type: String, required: true, maxlength: 120 }, // e.g. "CC0", "CC-BY-4.0", "owned"
    premiumOnly: { type: Boolean, default: false },
    playCount: { type: Number, default: 0, min: 0, index: true },
    likeCount: { type: Number, default: 0, min: 0 },
    skipCount: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: ['pending', 'approved', 'removed'], default: 'pending', index: true },
    releasedAt: { type: Date, default: Date.now, index: true },
  },
  { timestamps: true },
);
songSchema.index({ title: 'text' });
// Paged lists sort by `<field> desc, _id desc`. Each index ends in `_id` so MongoDB can return rows in that order straight from the
// index; without it, every request fetched ALL matching songs and sorted them in memory (see tests/integration/indexes.test.ts).
songSchema.index({ status: 1, playCount: -1, _id: -1 });
songSchema.index({ status: 1, releasedAt: -1, _id: -1 });
songSchema.index({ genreIds: 1, status: 1, playCount: -1, _id: -1 });
songSchema.index({ genreIds: 1, status: 1, releasedAt: -1, _id: -1 });
songSchema.index({ artistId: 1, status: 1, playCount: -1, _id: -1 });
songSchema.index({ artistId: 1, status: 1, releasedAt: -1, _id: -1 });
songSchema.index({ albumId: 1, trackNumber: 1 });

export const Song = model('Song', songSchema);
