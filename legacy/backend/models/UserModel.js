const mongoose = require('mongoose');

const userSchema = mongoose.Schema({
    firebaseUid: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true },
    avatar: { type: String, default: 'https://placehold.co/300x300/111827/ffffff?text=SW' },
    isAdmin: { type: Boolean, required: true, default: false },
    likedSongs: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Song' }],
    recentlyPlayed: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Song' }],
    playlists: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Playlist' }],
    favoriteGenres: [{ type: String }],
    totalListeningSeconds: { type: Number, default: 0 },
    lastActiveAt: { type: Date },
    fcmTokens: [{
        token: { type: String, required: true },
        platform: { type: String, enum: ['web', 'android', 'ios'], default: 'web' },
        updatedAt: { type: Date, default: Date.now },
    }],
}, {
    timestamps: true,
});

const User = mongoose.model('User', userSchema);
module.exports = User;
