const mongoose = require('mongoose');

const playlistSchema = mongoose.Schema({
    name: { type: String, required: true },
    description: { type: String },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    songs: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Song' }],
    coverImage: { type: String, default: 'https://res.cloudinary.com/demo/image/upload/v1625211149/sample.jpg' },
    isPublic: { type: Boolean, default: true },
}, {
    timestamps: true,
});

const Playlist = mongoose.model('Playlist', playlistSchema);
module.exports = Playlist;
