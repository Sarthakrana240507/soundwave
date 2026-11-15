const Song = require('../models/SongModel');
const User = require('../models/UserModel');
const History = require('../models/HistoryModel');

// @desc    Get recommendations for a user
// @route   GET /api/songs/recommendations
// @access  Private
const getRecommendations = async (req, res) => {
    try {
        const user = await User.findById(req.user._id).populate('likedSongs recentlyPlayed');

        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }

        const history = await History.find({ user: user._id })
            .populate('song')
            .sort({ playedAt: -1 })
            .limit(100);

        const heardSongs = history.map(item => item.song).filter(Boolean);
        const baseSongs = [...user.likedSongs, ...user.recentlyPlayed, ...heardSongs]
            .filter(Boolean);
        const excludedIds = baseSongs.map(song => song._id);

        const genreScore = new Map();
        const artistScore = new Map();

        const addScore = (map, key, score) => {
            if (!key) return;
            map.set(key, (map.get(key) || 0) + score);
        };

        user.favoriteGenres.forEach(genre => addScore(genreScore, genre, 4));
        user.likedSongs.forEach(song => {
            addScore(genreScore, song.genre, 8);
            addScore(artistScore, song.artist, 6);
        });
        user.recentlyPlayed.forEach(song => {
            addScore(genreScore, song.genre, 3);
            addScore(artistScore, song.artist, 2);
        });
        history.forEach(item => {
            if (!item.song) return;
            const completionBoost = item.completed ? 3 : 0;
            addScore(genreScore, item.song.genre, 2 + completionBoost);
            addScore(artistScore, item.song.artist, 1 + completionBoost);
        });

        const genres = [...genreScore.keys()];
        const artists = [...artistScore.keys()];
        const candidates = await Song.find({
            isPublished: true,
            _id: { $nin: excludedIds },
            ...(genres.length || artists.length ? {
                $or: [
                    { genre: { $in: genres } },
                    { artist: { $in: artists } },
                ],
            } : {}),
        }).limit(100);

        const scored = candidates
            .map(song => {
                const score =
                    (genreScore.get(song.genre) || 0) +
                    (artistScore.get(song.artist) || 0) +
                    (song.popularity || 0) / 20 +
                    (song.plays || 0) / 100;
                return { song, score };
            })
            .sort((a, b) => b.score - a.score)
            .map(item => item.song);

        let recommendedSongs = scored.slice(0, 20);

        if (recommendedSongs.length < 10) {
            const popularSongs = await Song.find({
                isPublished: true,
                _id: {
                    $nin: [
                        ...excludedIds,
                        ...recommendedSongs.map(song => song._id),
                    ],
                },
            })
                .sort({ popularity: -1 })
                .limit(20 - recommendedSongs.length);

            recommendedSongs = [...recommendedSongs, ...popularSongs];
        }

        res.json(recommendedSongs);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

module.exports = { getRecommendations };
