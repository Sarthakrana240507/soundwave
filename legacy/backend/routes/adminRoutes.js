const express = require('express');
const {
    createSong,
    updateSong,
    deleteSong,
    createArtist,
    createAlbum,
    listUsers,
    updateUserRole,
} = require('../controllers/adminController');
const { protect, admin } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(protect, admin);

router.route('/songs').post(createSong);
router.route('/songs/:id').put(updateSong).delete(deleteSong);
router.route('/artists').post(createArtist);
router.route('/albums').post(createAlbum);
router.route('/users').get(listUsers);
router.route('/users/:id/role').put(updateUserRole);

module.exports = router;
