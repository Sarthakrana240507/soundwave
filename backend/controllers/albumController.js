const Album = require('../models/AlbumModel');
const Song = require('../models/SongModel');

// @desc    Get albums
// @route   GET /api/albums
// @access  Public
const getAlbums = async (req, res) => {
    const albums = await Album.find({})
        .populate('artistRef')
        .populate('songs')
        .sort({ releaseDate: -1, createdAt: -1 })
        .limit(50);

    res.json(albums);
};

// @desc    Get album details
// @route   GET /api/albums/:id
// @access  Public
const getAlbumById = async (req, res) => {
    const album = await Album.findById(req.params.id)
        .populate('artistRef')
        .populate('songs');

    if (!album) {
        res.status(404);
        throw new Error('Album not found');
    }

    const songs = album.songs?.length
        ? album.songs
        : await Song.find({
            isPublished: true,
            $or: [{ albumRef: album._id }, { album: album.title }],
        }).sort({ createdAt: 1 });

    res.json({ album, songs });
};

module.exports = { getAlbums, getAlbumById };
