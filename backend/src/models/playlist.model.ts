import { Schema, model } from 'mongoose';

const playlistSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, maxlength: 500 },
    coverUrl: String,
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    visibility: { type: String, enum: ['public', 'private'], default: 'private' },
    collaborative: { type: Boolean, default: false },
    collaborators: [
      {
        userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
        permission: { type: String, enum: ['view', 'edit'], default: 'edit' },
        _id: false,
      },
    ],
    // Ordered entries; unique songs per playlist enforced in the service (and via $addToSet-style filters).
    items: [
      {
        songId: { type: Schema.Types.ObjectId, ref: 'Song', required: true },
        addedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
        addedAt: { type: Date, default: Date.now },
        _id: false,
      },
    ],
    // Optimistic concurrency token for conflict detection on collaborative edits.
    version: { type: Number, default: 1 },
    history: [
      {
        version: Number,
        action: { type: String, enum: ['add', 'remove', 'reorder', 'rename', 'create'] },
        by: { type: Schema.Types.ObjectId, ref: 'User' },
        at: { type: Date, default: Date.now },
        _id: false,
      },
    ],
    followerCount: { type: Number, default: 0, min: 0 },
    featured: { type: Boolean, default: false, index: true },
  },
  { timestamps: true },
);
playlistSchema.index({ name: 'text' });
playlistSchema.index({ visibility: 1, followerCount: -1 });
// A user's playlists = owned OR collaborated; each $or branch is served in `updatedAt desc, _id desc` order from its own index.
playlistSchema.index({ ownerId: 1, updatedAt: -1, _id: -1 });
playlistSchema.index({ 'collaborators.userId': 1, updatedAt: -1, _id: -1 });

export const Playlist = model('Playlist', playlistSchema);
