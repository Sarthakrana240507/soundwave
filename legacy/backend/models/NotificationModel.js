const mongoose = require('mongoose');

const notificationSchema = mongoose.Schema({
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    title: { type: String, required: true, trim: true },
    body: { type: String, required: true, trim: true },
    type: {
        type: String,
        enum: ['new_song', 'playlist_update', 'recommendation', 'system'],
        default: 'system',
    },
    data: { type: mongoose.Schema.Types.Mixed, default: {} },
    readAt: { type: Date },
    sentAt: { type: Date, default: Date.now, index: true },
}, {
    timestamps: true,
});

notificationSchema.index({ user: 1, readAt: 1, sentAt: -1 });

const Notification = mongoose.model('Notification', notificationSchema);
module.exports = Notification;
