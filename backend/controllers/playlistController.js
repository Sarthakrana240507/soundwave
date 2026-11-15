const Playlist = require('../models/PlaylistModel');
const AnalyticsEvent = require('../models/AnalyticsEventModel');

// @desc    Create a playlist
// @route   POST /api/playlists
// @access  Private
const createPlaylist = async (req, res) => {
    const { name, description, isPublic, coverImage } = req.body;

    if (!name || !name.trim()) {
        res.status(400);
        throw new Error('Playlist name is required');
    }

    const playlist = await Playlist.create({
        name: name.trim(),
        description,
        isPublic,
        coverImage,
        user: req.user._id,
    });

    await AnalyticsEvent.create({
        user: req.user._id,
        playlist: playlist._id,
        event: 'playlist_create',
    });

    res.status(201).json(playlist);
};

// @desc    Get user playlists
// @route   GET /api/playlists/my
// @access  Private
const getMyPlaylists = async (req, res) => {
    const playlists = await Playlist.find({ user: req.user._id })
        .populate('songs')
        .sort({ updatedAt: -1 });
    res.json(playlists);
};

// @desc    Get a playlist by id
// @route   GET /api/playlists/:id
// @access  Public/private owner
const getPlaylistById = async (req, res) => {
    const playlist = await Playlist.findById(req.params.id)
        .populate('songs')
        .populate('user', 'name avatar');

    if (!playlist) {
        res.status(404);
        throw new Error('Playlist not found');
    }

    if (!playlist.isPublic && (!req.user || playlist.user._id.toString() !== req.user._id.toString())) {
        res.status(401);
        throw new Error('Not authorized to view this playlist');
    }

    res.json(playlist);
};

// @desc    Update a playlist
// @route   PUT /api/playlists/:id
// @access  Private
const updatePlaylist = async (req, res) => {
    const playlist = await Playlist.findById(req.params.id);

    if (!playlist) {
        res.status(404);
        throw new Error('Playlist not found');
    }

    if (playlist.user.toString() !== req.user._id.toString()) {
        res.status(401);
        throw new Error('Not authorized');
    }

    const { name, description, isPublic, coverImage } = req.body;
    if (name) playlist.name = name.trim();
    if (description !== undefined) playlist.description = description;
    if (isPublic !== undefined) playlist.isPublic = Boolean(isPublic);
    if (coverImage) playlist.coverImage = coverImage;

    await playlist.save();
    res.json(playlist);
};

// @desc    Add song to playlist
// @route   PUT /api/playlists/:id/add
// @access  Private
const addSongToPlaylist = async (req, res) => {
    const playlist = await Playlist.findById(req.params.id);
    const { songId } = req.body;

    if (playlist) {
        if (playlist.user.toString() !== req.user._id.toString()) {
            res.status(401);
            throw new Error('Not authorized');
        }
        if (!playlist.songs.includes(songId)) {
            playlist.songs.push(songId);
            await playlist.save();
        }
        res.json(playlist);
    } else {
        res.status(404);
        throw new Error('Playlist not found');
    }
};

// @desc    Remove song from playlist
// @route   PUT /api/playlists/:id/remove
// @access  Private
const removeSongFromPlaylist = async (req, res) => {
    const playlist = await Playlist.findById(req.params.id);
    const { songId } = req.body;

    if (!playlist) {
        res.status(404);
        throw new Error('Playlist not found');
    }

    if (playlist.user.toString() !== req.user._id.toString()) {
        res.status(401);
        throw new Error('Not authorized');
    }

    playlist.songs = playlist.songs.filter(id => id.toString() !== songId);
    await playlist.save();
    res.json(playlist);
};

// @desc    Delete playlist
// @route   DELETE /api/playlists/:id
// @access  Private
const deletePlaylist = async (req, res) => {
    const playlist = await Playlist.findById(req.params.id);

    if (!playlist) {
        res.status(404);
        throw new Error('Playlist not found');
    }

    if (playlist.user.toString() !== req.user._id.toString()) {
        res.status(401);
        throw new Error('Not authorized');
    }

    await playlist.deleteOne();
    res.json({ message: 'Playlist deleted' });
};

module.exports = {
    createPlaylist,
    getMyPlaylists,
    getPlaylistById,
    updatePlaylist,
    addSongToPlaylist,
    removeSongFromPlaylist,
    deletePlaylist,
};
