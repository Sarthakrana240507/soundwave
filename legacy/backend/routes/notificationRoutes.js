const express = require('express');
const {
    getNotifications,
    markNotificationRead,
    createNotification,
} = require('../controllers/notificationController');
const { protect, admin } = require('../middleware/authMiddleware');

const router = express.Router();

router.route('/').get(protect, getNotifications).post(protect, admin, createNotification);
router.route('/:id/read').put(protect, markNotificationRead);

module.exports = router;
