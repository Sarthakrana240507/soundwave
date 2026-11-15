const Artist = require('../models/ArtistModel');
const Song = require('../models/SongModel');
const Album = require('../models/AlbumModel');

// @desc    Get popular artists
// @route   GET /api/artists
// @access  Public
const getArtists = async (req, res) => {
    const artists = await Artist.find({})
        .sort({ popularity: -1, followers: -1, createdAt: -1 })
        .limit(50);

    res.json(artists);
};

// @desc    Get artist profile with songs and albums
// @route   GET /api/artists/:id
// @access  Public
const getArtistById = async (req, res) => {
    const artist = await Artist.findById(req.params.id);
    if (!artist) {
        res.status(404);
        throw new Error('Artist not found');
    }

    const [songs, albums] = await Promise.all([
        Song.find({
            isPublished: true,
            $or: [{ artistRef: artist._id }, { artist: artist.name }],
        }).sort({ plays: -1 }).limit(20),
        Album.find({
            $or: [{ artistRef: artist._id }, { artist: artist.name }],
        }).sort({ releaseDate: -1, createdAt: -1 }).limit(20),
    ]);

    res.json({ artist, songs, albums });
};

module.exports = { getArtists, getArtistById };
