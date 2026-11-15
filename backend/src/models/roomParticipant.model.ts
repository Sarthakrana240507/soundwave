import { Schema, model } from 'mongoose';

const schema = new Schema(
  {
    roomId: { type: Schema.Types.ObjectId, ref: 'ListeningRoom', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    role: { type: String, enum: ['host', 'participant'], default: 'participant' },
    joinedAt: { type: Date, default: Date.now },
    leftAt: Date,
    online: { type: Boolean, default: true },
  },
  { timestamps: false },
);
schema.index({ roomId: 1, userId: 1 }, { unique: true });
schema.index({ userId: 1, online: 1 });

export const RoomParticipant = model('RoomParticipant', schema, 'roomParticipants');
