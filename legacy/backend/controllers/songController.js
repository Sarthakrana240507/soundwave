const Song = require('../models/SongModel');
const History = require('../models/HistoryModel');
const User = require('../models/UserModel');
const axios = require('axios');

// @desc    Get all songs
// @route   GET /api/songs
// @access  Public
const getSongs = async (req, res) => {
    try {
        const songs = await Song.find({ isPublished: true })
            .populate('artistRef albumRef')
            .sort({ popularity: -1, createdAt: -1 })
            .limit(100);
        res.json(songs);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get song by ID
// @route   GET /api/songs/:id
// @access  Public
const getSongById = async (req, res) => {
    try {
        const song = await Song.findOne({ _id: req.params.id, isPublished: true })
            .populate('artistRef albumRef');
        if (song) {
            res.json(song);
        } else {
            res.status(404).json({ message: 'Song not found' });
        }
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Search songs
// @route   GET /api/songs/search
// @access  Public
const searchSongs = async (req, res) => {
    try {
        const hasKeyword = Boolean(req.query.keyword);
        const keyword = hasKeyword ? {
            $or: [
                { title: { $regex: req.query.keyword, $options: 'i' } },
                { artist: { $regex: req.query.keyword, $options: 'i' } },
                { album: { $regex: req.query.keyword, $options: 'i' } },
                { genre: { $regex: req.query.keyword, $options: 'i' } },
            ]
        } : {};

        let songs = await Song.find({ isPublished: true, ...keyword })
            .populate('artistRef albumRef')
            .limit(30);

        if (hasKeyword && songs.length === 0) {
            songs = await Song.find({ isPublished: true })
                .populate('artistRef albumRef')
                .sort({ popularity: -1, plays: -1 })
                .limit(30);
        }

        res.json(songs);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Stream a song through the backend to avoid browser CORS blocks
// @route   GET /api/songs/:id/stream
// @access  Public
const streamSong = async (req, res) => {
    try {
        const song = await Song.findOne({ _id: req.params.id, isPublished: true });
        const sourceUrl = song?.url || req.query.url;

        if (!sourceUrl || !/^https?:\/\//i.test(sourceUrl)) {
            return res.status(404).json({ message: 'Song not found' });
        }

        const headers = {};
        if (req.headers.range) {
            headers.Range = req.headers.range;
        }

        const response = await axios.get(sourceUrl, {
            responseType: 'stream',
            headers,
            timeout: 20000,
            validateStatus: (status) => status >= 200 && status < 400,
        });

        res.status(response.status);
        res.set({
            'Content-Type': response.headers['content-type'] || song?.mimeType || 'audio/mpeg',
            'Accept-Ranges': response.headers['accept-ranges'] || 'bytes',
            'Cache-Control': 'public, max-age=3600',
        });

        if (response.headers['content-length']) {
            res.set('Content-Length', response.headers['content-length']);
        }
        if (response.headers['content-range']) {
            res.set('Content-Range', response.headers['content-range']);
        }

        response.data.pipe(res);
    } catch (error) {
        console.error('Song stream failed:', error.message);
        res.status(502).json({ message: 'Unable to stream this song' });
    }
};

// @desc    Record a song play
// @route   POST /api/songs/:id/play
// @access  Private
const recordSongPlay = async (req, res) => {
    try {
        const song = await Song.findById(req.params.id);
        if (!song) {
            return res.status(404).json({ message: 'Song not found' });
        }

        const durationPlayed = Number(req.body.durationPlayed || 0);
        const completed = Boolean(req.body.completed);

        await History.create({
            user: req.user._id,
            song: song._id,
            source: req.body.source || 'player',
            device: req.body.device || 'web',
            durationPlayed,
            completed,
        });

        song.plays += 1;
        song.popularity = Math.min(100, song.popularity + 1);
        await song.save();

        const user = await User.findById(req.user._id);
        user.recentlyPlayed = user.recentlyPlayed.filter(id => id.toString() !== song._id.toString());
        user.recentlyPlayed.unshift(song._id);
        user.recentlyPlayed = user.recentlyPlayed.slice(0, 20);
        user.totalListeningSeconds += durationPlayed;
        user.lastActiveAt = new Date();
        await user.save();

        res.status(201).json({ message: 'Play recorded', plays: song.plays });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get recently played history
// @route   GET /api/songs/history
// @access  Private
const getHistory = async (req, res) => {
    try {
        const history = await History.find({ user: req.user._id })
            .populate('song')
            .sort({ playedAt: -1 })
            .limit(50);

        res.json(history);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

module.exports = { getSongs, getSongById, searchSongs, streamSong, recordSongPlay, getHistory };
