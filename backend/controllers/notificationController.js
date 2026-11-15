const admin = require('../config/firebase');
const Notification = require('../models/NotificationModel');
const User = require('../models/UserModel');

const sendPushToUser = async (user, notification) => {
    if (!admin.apps?.length || !admin.messaging || !user.fcmTokens.length) {
        return { sent: 0, skipped: true };
    }

    const tokens = user.fcmTokens.map(entry => entry.token);
    const response = await admin.messaging().sendEachForMulticast({
        tokens,
        notification: {
            title: notification.title,
            body: notification.body,
        },
        data: Object.fromEntries(
            Object.entries(notification.data || {}).map(([key, value]) => [key, String(value)]),
        ),
    });

    return { sent: response.successCount, failed: response.failureCount };
};

// @desc    List notifications
// @route   GET /api/notifications
// @access  Private
const getNotifications = async (req, res) => {
    const notifications = await Notification.find({
        $or: [{ user: req.user._id }, { user: { $exists: false } }, { user: null }],
    })
        .sort({ sentAt: -1 })
        .limit(50);

    res.json(notifications);
};

// @desc    Mark notification as read
// @route   PUT /api/notifications/:id/read
// @access  Private
const markNotificationRead = async (req, res) => {
    const notification = await Notification.findOne({
        _id: req.params.id,
        $or: [{ user: req.user._id }, { user: null }],
    });

    if (!notification) {
        res.status(404);
        throw new Error('Notification not found');
    }

    notification.readAt = new Date();
    await notification.save();
    res.json(notification);
};

// @desc    Create a notification for one user or all users
// @route   POST /api/notifications
// @access  Admin
const createNotification = async (req, res) => {
    const { userId, title, body, type = 'system', data = {}, push = true } = req.body;

    if (!title || !body) {
        res.status(400);
        throw new Error('title and body are required');
    }

    if (userId) {
        const user = await User.findById(userId);
        if (!user) {
            res.status(404);
            throw new Error('User not found');
        }

        const notification = await Notification.create({ user: userId, title, body, type, data });
        const pushResult = push ? await sendPushToUser(user, notification) : { sent: 0 };
        return res.status(201).json({ notification, pushResult });
    }

    const users = await User.find({});
    const notifications = await Notification.insertMany(
        users.map(user => ({ user: user._id, title, body, type, data })),
    );

    let sent = 0;
    if (push) {
        const results = await Promise.all(users.map((user, index) => sendPushToUser(user, notifications[index])));
        sent = results.reduce((total, result) => total + (result.sent || 0), 0);
    }

    res.status(201).json({ count: notifications.length, pushSent: sent });
};

module.exports = { getNotifications, markNotificationRead, createNotification };
