const express = require('express');
const { getAlbums, getAlbumById } = require('../controllers/albumController');

const router = express.Router();

router.route('/').get(getAlbums);
router.route('/:id').get(getAlbumById);

module.exports = router;
