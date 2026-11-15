const User = require('../models/UserModel');
const Song = require('../models/SongModel');
const AnalyticsEvent = require('../models/AnalyticsEventModel');

// @desc    Get user profile
// @route   GET /api/users/profile
// @access  Private
const getUserProfile = async (req, res) => {
    const user = await User.findById(req.user._id).populate('likedSongs recentlyPlayed');

    if (user) {
        res.json({
            _id: user._id,
            name: user.name,
            email: user.email,
            isAdmin: user.isAdmin,
            avatar: user.avatar,
            likedSongs: user.likedSongs,
            recentlyPlayed: user.recentlyPlayed,
            favoriteGenres: user.favoriteGenres,
            totalListeningSeconds: user.totalListeningSeconds,
        });
    } else {
        res.status(404);
        throw new Error('User not found');
    }
};

// @desc    Like a song
// @route   POST /api/users/like/:songId
// @access  Private
const likeSong = async (req, res) => {
    const user = await User.findById(req.user._id);
    const song = await Song.findById(req.params.songId);
    const songId = req.params.songId;

    if (!song) {
        res.status(404);
        throw new Error('Song not found');
    }

    let liked = false;
    if (user.likedSongs.some(id => id.toString() === songId)) {
        user.likedSongs = user.likedSongs.filter(id => id.toString() !== songId);
    } else {
        user.likedSongs.push(songId);
        liked = true;
        if (song.genre && !user.favoriteGenres.includes(song.genre)) {
            user.favoriteGenres.push(song.genre);
        }
    }

    await user.save();
    await AnalyticsEvent.create({
        user: user._id,
        song: song._id,
        event: 'song_like',
        metadata: { liked },
    });

    res.json({ likedSongs: user.likedSongs, liked });
};

// @desc    Add to recently played
// @route   POST /api/users/recent/:songId
// @access  Private
const addToRecent = async (req, res) => {
    const user = await User.findById(req.user._id);
    const songId = req.params.songId;

    // Remove if already exists to move to top
    user.recentlyPlayed = user.recentlyPlayed.filter(id => id.toString() !== songId);
    user.recentlyPlayed.unshift(songId);

    // Keep only last 20
    if (user.recentlyPlayed.length > 20) {
        user.recentlyPlayed.pop();
    }

    await user.save();
    res.json(user.recentlyPlayed);
};

// @desc    Update user profile
// @route   PUT /api/users/profile
// @access  Private
const updateUserProfile = async (req, res) => {
    const user = await User.findById(req.user._id);

    if (!user) {
        res.status(404);
        throw new Error('User not found');
    }

    const { name, avatar, favoriteGenres } = req.body;
    if (name) user.name = name.trim();
    if (avatar) user.avatar = avatar.trim();
    if (Array.isArray(favoriteGenres)) {
        user.favoriteGenres = favoriteGenres.map(genre => String(genre).trim()).filter(Boolean);
    }

    await user.save();
    res.json({
        _id: user._id,
        name: user.name,
        email: user.email,
        isAdmin: user.isAdmin,
        avatar: user.avatar,
        favoriteGenres: user.favoriteGenres,
        totalListeningSeconds: user.totalListeningSeconds,
    });
};

// @desc    Save a Firebase Cloud Messaging token
// @route   POST /api/users/fcm-token
// @access  Private
const registerFcmToken = async (req, res) => {
    const { token, platform = 'web' } = req.body;
    if (!token) {
        res.status(400);
        throw new Error('FCM token is required');
    }

    const user = await User.findById(req.user._id);
    user.fcmTokens = user.fcmTokens.filter(entry => entry.token !== token);
    user.fcmTokens.push({ token, platform, updatedAt: new Date() });
    await user.save();

    res.status(201).json({ message: 'FCM token registered' });
};

module.exports = { getUserProfile, updateUserProfile, likeSong, addToRecent, registerFcmToken };
