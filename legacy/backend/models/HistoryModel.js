const mongoose = require('mongoose');

const historySchema = mongoose.Schema({
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    song: { type: mongoose.Schema.Types.ObjectId, ref: 'Song', required: true, index: true },
    source: {
        type: String,
        enum: ['home', 'search', 'library', 'playlist', 'album', 'artist', 'recommendation', 'download', 'player'],
        default: 'player',
    },
    device: { type: String, default: 'web' },
    durationPlayed: { type: Number, default: 0, min: 0 },
    completed: { type: Boolean, default: false },
    playedAt: { type: Date, default: Date.now, index: true },
}, {
    timestamps: true,
});

historySchema.index({ user: 1, playedAt: -1 });
historySchema.index({ song: 1, playedAt: -1 });

const History = mongoose.model('History', historySchema);
module.exports = History;
