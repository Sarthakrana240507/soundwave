const AnalyticsEvent = require('../models/AnalyticsEventModel');
const Song = require('../models/SongModel');
const Artist = require('../models/ArtistModel');
const User = require('../models/UserModel');

// @desc    Track analytics event
// @route   POST /api/analytics/track
// @access  Private
const trackEvent = async (req, res) => {
    const { event, song, playlist, duration = 0, platform = 'web', metadata = {} } = req.body;

    if (!event) {
        res.status(400);
        throw new Error('event is required');
    }

    const analyticsEvent = await AnalyticsEvent.create({
        user: req.user._id,
        event,
        song,
        playlist,
        duration,
        platform,
        metadata,
    });

    res.status(201).json(analyticsEvent);
};

// @desc    Get admin analytics dashboard
// @route   GET /api/analytics/dashboard
// @access  Admin
const getDashboard = async (req, res) => {
    const since = new Date();
    since.setDate(since.getDate() - 30);

    const [
        dailyActiveUsers,
        mostPlayedSongs,
        popularArtists,
        listeningDuration,
        totals,
    ] = await Promise.all([
        AnalyticsEvent.distinct('user', { createdAt: { $gte: since } }),
        AnalyticsEvent.aggregate([
            { $match: { event: { $in: ['song_play', 'song_complete'] }, song: { $exists: true } } },
            { $group: { _id: '$song', plays: { $sum: 1 }, duration: { $sum: '$duration' } } },
            { $sort: { plays: -1 } },
            { $limit: 10 },
            { $lookup: { from: 'songs', localField: '_id', foreignField: '_id', as: 'song' } },
            { $unwind: '$song' },
        ]),
        Song.aggregate([
            { $group: { _id: '$artist', plays: { $sum: '$plays' }, popularity: { $avg: '$popularity' } } },
            { $sort: { plays: -1, popularity: -1 } },
            { $limit: 10 },
        ]),
        AnalyticsEvent.aggregate([
            { $match: { duration: { $gt: 0 } } },
            { $group: { _id: null, seconds: { $sum: '$duration' } } },
        ]),
        Promise.all([
            User.countDocuments(),
            Song.countDocuments(),
            Artist.countDocuments(),
            AnalyticsEvent.countDocuments(),
        ]),
    ]);

    res.json({
        dailyActiveUsers: dailyActiveUsers.length,
        mostPlayedSongs,
        popularArtists,
        listeningDurationSeconds: listeningDuration[0]?.seconds || 0,
        totals: {
            users: totals[0],
            songs: totals[1],
            artists: totals[2],
            events: totals[3],
        },
    });
};

module.exports = { trackEvent, getDashboard };
