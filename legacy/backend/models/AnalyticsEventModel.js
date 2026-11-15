const mongoose = require('mongoose');

const analyticsEventSchema = mongoose.Schema({
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    event: {
        type: String,
        enum: ['app_open', 'song_play', 'song_complete', 'song_like', 'playlist_create', 'download_create', 'notification_open'],
        required: true,
        index: true,
    },
    song: { type: mongoose.Schema.Types.ObjectId, ref: 'Song', index: true },
    playlist: { type: mongoose.Schema.Types.ObjectId, ref: 'Playlist' },
    duration: { type: Number, default: 0, min: 0 },
    platform: { type: String, default: 'web' },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
}, {
    timestamps: true,
});

analyticsEventSchema.index({ createdAt: -1 });
analyticsEventSchema.index({ user: 1, createdAt: -1 });

const AnalyticsEvent = mongoose.model('AnalyticsEvent', analyticsEventSchema);
module.exports = AnalyticsEvent;
