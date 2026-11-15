const express = require('express');
const { getDownloads, createDownload, deleteDownload } = require('../controllers/downloadController');
const { protect } = require('../middleware/authMiddleware');

const router = express.Router();

router.route('/').get(protect, getDownloads).post(protect, createDownload);
router.route('/:id').delete(protect, deleteDownload);

module.exports = router;
