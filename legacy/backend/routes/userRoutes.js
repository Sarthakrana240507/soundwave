const express = require('express');
const { getUserProfile, updateUserProfile, likeSong, addToRecent, registerFcmToken } = require('../controllers/userController');
const { protect } = require('../middleware/authMiddleware');
const router = express.Router();

router.route('/profile').get(protect, getUserProfile).put(protect, updateUserProfile);
router.route('/like/:songId').post(protect, likeSong);
router.route('/recent/:songId').post(protect, addToRecent);
router.route('/fcm-token').post(protect, registerFcmToken);

module.exports = router;
