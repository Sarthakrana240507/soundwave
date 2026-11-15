const mongoose = require('mongoose');

const downloadSchema = mongoose.Schema({
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    song: { type: mongoose.Schema.Types.ObjectId, ref: 'Song', required: true },
    deviceId: { type: String, required: true },
    deviceName: { type: String, default: 'Unknown device' },
    platform: { type: String, enum: ['web', 'android', 'ios', 'desktop'], default: 'web' },
    status: { type: String, enum: ['queued', 'ready', 'deleted'], default: 'ready' },
    localUri: { type: String },
    downloadedAt: { type: Date, default: Date.now },
    lastValidatedAt: { type: Date, default: Date.now },
}, {
    timestamps: true,
});

downloadSchema.index({ user: 1, song: 1, deviceId: 1 }, { unique: true });

const Download = mongoose.model('Download', downloadSchema);
module.exports = Download;
