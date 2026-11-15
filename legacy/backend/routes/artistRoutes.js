const express = require('express');
const { getArtists, getArtistById } = require('../controllers/artistController');

const router = express.Router();

router.route('/').get(getArtists);
router.route('/:id').get(getArtistById);

module.exports = router;
