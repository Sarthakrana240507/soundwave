import { Schema, model } from 'mongoose';

const albumSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    artistId: { type: Schema.Types.ObjectId, ref: 'Artist', required: true, index: true },
    coverUrl: String,
    releaseDate: { type: Date, required: true, index: true },
    genreIds: [{ type: Schema.Types.ObjectId, ref: 'Genre' }],
    type: { type: String, enum: ['album', 'single', 'ep'], default: 'album' },
    trackCount: { type: Number, default: 0, min: 0 },
    durationSec: { type: Number, default: 0, min: 0 },
    saveCount: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: ['pending', 'approved', 'removed'], default: 'approved', index: true },
  },
  { timestamps: true },
);
albumSchema.index({ title: 'text' });
albumSchema.index({ status: 1, releaseDate: -1, _id: -1 });
albumSchema.index({ artistId: 1, status: 1, releaseDate: -1, _id: -1 });

export const Album = model('Album', albumSchema);
