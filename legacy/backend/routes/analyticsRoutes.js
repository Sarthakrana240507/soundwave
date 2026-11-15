const express = require('express');
const { trackEvent, getDashboard } = require('../controllers/analyticsController');
const { protect, admin } = require('../middleware/authMiddleware');

const router = express.Router();

router.route('/track').post(protect, trackEvent);
router.route('/dashboard').get(protect, admin, getDashboard);

module.exports = router;
