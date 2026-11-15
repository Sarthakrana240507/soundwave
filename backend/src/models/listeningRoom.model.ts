import { Schema, model } from 'mongoose';

const schema = new Schema(
  {
    code: { type: String, required: true, unique: true, uppercase: true, minlength: 6, maxlength: 12 },
    hostId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    status: { type: String, enum: ['open', 'closed'], default: 'open', index: true },
    queue: [{ songId: { type: Schema.Types.ObjectId, ref: 'Song' }, addedBy: { type: Schema.Types.ObjectId, ref: 'User' }, _id: false }],
    // Server-authoritative playback state. Clients compute position = positionMs + (now - updatedAtServer).
    playback: {
      songId: { type: Schema.Types.ObjectId, ref: 'Song' },
      isPlaying: { type: Boolean, default: false },
      positionMs: { type: Number, default: 0, min: 0 },
      updatedAtServer: { type: Date, default: Date.now },
      revision: { type: Number, default: 0 },
    },
    maxParticipants: { type: Number, default: 20, min: 2, max: 100 },
    closedAt: Date,
  },
  { timestamps: true },
);

export const ListeningRoom = model('ListeningRoom', schema, 'listeningRooms');
