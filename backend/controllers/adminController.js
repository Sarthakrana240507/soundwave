const Song = require('../models/SongModel');
const Album = require('../models/AlbumModel');
const Artist = require('../models/ArtistModel');
const User = require('../models/UserModel');

const required = (body, fields) => fields.filter(field => !body[field]);

const createSong = async (req, res) => {
    const missing = required(req.body, ['title', 'artist', 'url', 'coverImage']);
    if (missing.length) {
        res.status(400);
        throw new Error(`Missing required fields: ${missing.join(', ')}`);
    }

    const song = await Song.create({
        ...req.body,
        uploadedBy: req.user._id,
    });

    res.status(201).json(song);
};

const updateSong = async (req, res) => {
    const song = await Song.findByIdAndUpdate(req.params.id, req.body, {
        new: true,
        runValidators: true,
    });

    if (!song) {
        res.status(404);
        throw new Error('Song not found');
    }

    res.json(song);
};

const deleteSong = async (req, res) => {
    const song = await Song.findById(req.params.id);
    if (!song) {
        res.status(404);
        throw new Error('Song not found');
    }

    song.isPublished = false;
    await song.save();
    res.json({ message: 'Song unpublished' });
};

const createArtist = async (req, res) => {
    const missing = required(req.body, ['name', 'image']);
    if (missing.length) {
        res.status(400);
        throw new Error(`Missing required fields: ${missing.join(', ')}`);
    }

    const artist = await Artist.create(req.body);
    res.status(201).json(artist);
};

const createAlbum = async (req, res) => {
    const missing = required(req.body, ['title', 'artist', 'coverImage']);
    if (missing.length) {
        res.status(400);
        throw new Error(`Missing required fields: ${missing.join(', ')}`);
    }

    const album = await Album.create(req.body);
    res.status(201).json(album);
};

const listUsers = async (req, res) => {
    const users = await User.find({})
        .select('-fcmTokens')
        .sort({ createdAt: -1 })
        .limit(100);

    res.json(users);
};

const updateUserRole = async (req, res) => {
    const user = await User.findByIdAndUpdate(
        req.params.id,
        { isAdmin: Boolean(req.body.isAdmin) },
        { new: true },
    ).select('-fcmTokens');

    if (!user) {
        res.status(404);
        throw new Error('User not found');
    }

    res.json(user);
};

module.exports = {
    createSong,
    updateSong,
    deleteSong,
    createArtist,
    createAlbum,
    listUsers,
    updateUserRole,
};
