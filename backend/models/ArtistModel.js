const mongoose = require('mongoose');

const artistSchema = mongoose.Schema({
    name: { type: String, required: true, unique: true },
    bio: { type: String },
    image: { type: String, required: true },
    genres: [{ type: String }],
    popularity: { type: Number, default: 0 },
    followers: { type: Number, default: 0 },
}, {
    timestamps: true,
});

const Artist = mongoose.model('Artist', artistSchema);
module.exports = Artist;
