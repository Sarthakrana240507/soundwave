const express = require('express');
const {
    createPlaylist,
    getMyPlaylists,
    getPlaylistById,
    updatePlaylist,
    addSongToPlaylist,
    removeSongFromPlaylist,
    deletePlaylist,
} = require('../controllers/playlistController');
const { protect } = require('../middleware/authMiddleware');
const router = express.Router();

router.route('/').post(protect, createPlaylist);
router.route('/my').get(protect, getMyPlaylists);
router.route('/:id').get(protect, getPlaylistById).put(protect, updatePlaylist).delete(protect, deletePlaylist);
router.route('/:id/add').put(protect, addSongToPlaylist);
router.route('/:id/remove').put(protect, removeSongFromPlaylist);

module.exports = router;
