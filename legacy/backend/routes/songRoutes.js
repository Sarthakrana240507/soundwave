const express = require('express');
const { getSongs, getSongById, searchSongs, streamSong, recordSongPlay, getHistory } = require('../controllers/songController');
const { getRecommendations } = require('../controllers/recommendationController');
const { protect } = require('../middleware/authMiddleware');
const router = express.Router();

router.get('/', getSongs);
router.get('/recommendations', protect, getRecommendations);
router.get('/search', searchSongs);
router.get('/history', protect, getHistory);
router.post('/:id/play', protect, recordSongPlay);
router.get('/:id/stream', streamSong);
router.get('/:id', getSongById);

module.exports = router;
