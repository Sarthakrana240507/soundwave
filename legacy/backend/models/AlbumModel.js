const mongoose = require('mongoose');

const albumSchema = mongoose.Schema({
    title: { type: String, required: true },
    artist: { type: String, required: true },
    artistRef: { type: mongoose.Schema.Types.ObjectId, ref: 'Artist' },
    coverImage: { type: String, required: true },
    releaseDate: { type: Date },
    genre: { type: String },
    songs: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Song' }],
}, {
    timestamps: true,
});

const Album = mongoose.model('Album', albumSchema);
module.exports = Album;
