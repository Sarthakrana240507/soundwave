const mongoose = require('mongoose');

const songSchema = mongoose.Schema({
    title: { type: String, required: true },
    artist: { type: String, required: true },
    artistRef: { type: mongoose.Schema.Types.ObjectId, ref: 'Artist' },
    album: { type: String },
    albumRef: { type: mongoose.Schema.Types.ObjectId, ref: 'Album' },
    genre: { type: String },
    duration: { type: Number }, // in seconds
    url: { type: String, required: true },
    storagePath: { type: String },
    mimeType: { type: String, default: 'audio/mpeg' },
    coverImage: { type: String, required: true },
    popularity: { type: Number, default: 0 },
    plays: { type: Number, default: 0 },
    isPublished: { type: Boolean, default: true },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, {
    timestamps: true,
});

const Song = mongoose.model('Song', songSchema);
module.exports = Song;
